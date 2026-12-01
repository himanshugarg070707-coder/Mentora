import { randomUUID, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { duration, InputError, mediaTypes, string, validateLesson } from './lesson.js';
import { lessonHtml } from './render.js';
import { checkPrivateText, renderSite } from './site.js';
import { initializePilotQuota, remainingPilotRequests, reservePilotRequest } from './pilot-quota.js';
import { openStudioDatabase, writeTransaction } from './studio-db.js';

export const fileFor = { audio: 'carbon.mp3', video: 'carbon.mp4' };
const speech = text => `<speak>${text}</speak>`;
const add = (lesson, role, text) => lesson.messages.push({ role, text, id: randomUUID() });
const busy = { planning: 'plan', building: 'build', responding: 'followup' };
const progressLabels = new Map([
  ['preparing', 'Preparing the lesson workspace'],
  ['drafting', 'Working on the lesson draft'],
  ['checking', 'Checking the lesson files'],
  ['saving', 'Files checked. Saving the revision'],
  ['checked', 'Lesson files checked'],
]);

export function createStudio(filename, agent, renderer, { publishing = true, pilot = false, database } = {}) {
  const db = database ?? openStudioDatabase(filename, { legacyPilot: pilot });
  const workspace = pilot ? 'pilot' : 'owner';
  if (pilot) initializePilotQuota(db);
  const remainingRequests = () => pilot ? remainingPilotRequests(db) : undefined;
  const select = db.prepare('SELECT state FROM lessons WHERE id = ? AND workspace = ?');
  const lookup = db.prepare('SELECT state FROM lessons WHERE slug = ? AND workspace = ?');
  const owns = db.prepare('SELECT 1 FROM lessons WHERE id = ? AND workspace = ? AND (? IS NULL OR created_by = ?)');
  const creator = db.prepare('SELECT created_by FROM lessons WHERE id = ? AND workspace = ?');
  const save = db.prepare('UPDATE lessons SET state = ? WHERE id = ?');
  const catalog = db.prepare(`
    SELECT id, slug, workspace, created_by AS createdBy,
      json_extract(state, '$.status') AS status,
      json_extract(state, '$.brief.minutes') AS minutes,
      json_extract(state, '$.brief.request') AS request,
      json_extract(state, '$.repository.url') AS repositoryUrl,
      json_extract(state, '$.repository.status') AS repositoryStatus,
      json_extract(state, '$.published') AS published,
      json_extract(state, '$.trashedAt') AS trashedAt,
      json_extract(state, '$.revisions[#-1].document.title') AS title,
      json_extract(state, '$.revisions[#-1].id') AS latestRevision,
      json_array_length(state, '$.revisions') AS revisionCount,
      json_array_length(state, '$.sources') AS sourceCount,
      json_extract(state, '$.createdAt') AS createdAt,
      coalesce(json_extract(state, '$.updatedAt'), (
        SELECT max(json_extract(value, '$.publishedAt'))
        FROM json_each(state, '$.revisions')
      )) AS updatedAt
    FROM lessons
    WHERE workspace = ? AND (? IS NULL OR created_by = ?)
      AND (json_extract(state, '$.trashedAt') IS NOT NULL) = ?
    ORDER BY updatedAt DESC, rowid DESC
  `);
  const insertMedia = db.prepare('INSERT INTO media VALUES (?, ?, ?, ?)');
  const media = db.prepare('SELECT data FROM media WHERE lesson = ? AND revision = ? AND kind = ?');
  const deleteMedia = db.prepare('DELETE FROM media WHERE lesson = ?');
  const deleteLesson = db.prepare('DELETE FROM lessons WHERE id = ?');

  function lessonFor(statement, id) {
    const row = statement.get(String(id), workspace);
    if (!row) throw new InputError('Lesson not found.', 404);
    return JSON.parse(row.state);
  }

  function revisionFor(lesson, id) {
    const revision = lesson.revisions.find(item => item.id === id);
    if (!revision) throw new InputError('Revision not found.', 404);
    return revision;
  }

  function activeLesson(lesson) {
    if (lesson.trashedAt) throw new InputError('Lesson not found.', 404);
    return lesson;
  }

  const get = id => activeLesson(lessonFor(select, id));
  const put = lesson => {
    lesson.updatedAt = new Date().toISOString();
    save.run(JSON.stringify(lesson), lesson.id);
  };

  const transact = fn => writeTransaction(db, fn);

  for (const row of db.prepare('SELECT state FROM lessons WHERE workspace = ?').iterate(workspace)) {
    const lesson = JSON.parse(row.state);
    let changed = false;
    if (lesson.repository?.status === 'syncing') {
      lesson.repository.status = 'failed';
      lesson.repository.message = 'Sync was interrupted. Retry GitHub sync.';
      changed = true;
    }
    if (Object.hasOwn(busy, lesson.status)) {
      lesson.failedPhase = busy[lesson.status];
      lesson.status = 'failed';
      add(lesson, 'assistant', 'The service restarted during this request. Retry when you’re ready.');
      lesson.job = null;
      delete lesson.taskProgress;
      changed = true;
    }
    for (const revision of lesson.revisions) {
      const pending = Object.keys(revision.renderJobs ?? {});
      if (!pending.length) continue;
      for (const kind of pending) {
        revision.assets[kind] = 'failed';
      }
      delete revision.renderJobs;
      changed = true;
    }
    if (changed) put(lesson);
  }

  function view(lesson, withSources = false) {
    const label = progressLabels.get(lesson.taskProgress);
    return { ...lesson, taskProgress: label ? { stage: lesson.taskProgress, label } : undefined,
      sources: lesson.sources.map(({ name, text }) => withSources ? { name, text } : { name }),
      publishedPath: lesson.published ? `/l/${lesson.slug}` : null,
      revisions: lesson.revisions.map(({ document, site, scenes, ...revision }) => ({ ...revision, title: document.title, media: document.media.map(item => item.kind) })) };
  }

  function check(lesson, revision) {
    for (const item of revision.document.media) {
      if (item.required && !media.get(lesson.id, revision.id, item.kind)) {
        throw new InputError(`Required ${item.kind} is missing.`, 409);
      }
    }
    if (revision.site) {
      checkPrivateText(revision.site, lesson.sources);
      return;
    }
    lessonHtml(revision.document, revision.minutes, revision.assets, '/check');
    const documentText = JSON.stringify(revision.document);
    if (lesson.sources.some(source => documentText.includes(JSON.stringify(source.text).slice(1, -1)) ||
      revision.document.citations.some(citation => citation.title === source.name))) {
      throw new InputError('A private source appears in the generated page. Revise before publishing.', 409);
    }
  }

  function promote(lesson, revision) {
    if (!publishing) throw new InputError('Public hosting is pending. You can preview this revision.', 409);
    check(lesson, revision);
    lesson.published = revision.id;
    revision.publishedAt = new Date().toISOString();
    for (const item of lesson.revisions) item.publishWhenReady = false;
  }

  function clearPublication(lesson) {
    lesson.published = null;
    lesson.brief.autoPublish = false;
    for (const revision of lesson.revisions) revision.publishWhenReady = false;
  }

  function idle(lesson) {
    if (Object.hasOwn(busy, lesson.status) || lesson.repository?.status === 'syncing') {
      throw new InputError('Wait for the current request to finish.', 409);
    }
  }

  function buildModel(value) {
    if (value === undefined) return undefined;
    if (!agent.models?.includes(value)) throw new InputError('Choose an available lesson build model.');
    return value;
  }

  function startJob(lesson, phase, options) {
    const job = randomUUID();
    lesson.job = job;
    delete lesson.failedPhase;
    if (!options?.retry) delete lesson.runId;
    delete lesson.taskProgress;
    lesson.status = phase === 'followup' ? 'responding' : phase === 'plan' ? 'planning' : 'building';
    if (phase === 'task') lesson.taskProgress = 'preparing';
    if (pilot) {
      transact(() => {
        reservePilotRequest(db, { actor: creator.get(lesson.id, workspace).created_by, lesson: lesson.id });
        put(lesson);
      });
    } else {
      put(lesson);
    }

    void (async () => {
      try {
        const prior = lesson.revisions.at(-1);
        const record = fields => {
          const current = get(lesson.id);
          if (current.job === job) put(Object.assign(current, fields));
        };
        const result = await agent.respond(phase, lesson, (id, link, runId) => record({ thread: id, threadLink: link, runId }),
          project => record({ project }), repository => {
            const current = get(lesson.id);
            record({ repository: { ...current.repository, ...repository,
              message: repository.message } });
          }, { ...options, onProgress: taskProgress => {
            if (progressLabels.has(taskProgress) && taskProgress !== 'checked') record({ taskProgress });
          },
            readPriorMedia: kind => prior?.site ? media.get(lesson.id, prior.id, kind)?.data : undefined });
        const madeRevision = transact(() => {
          const current = get(lesson.id);
          if (current.job !== job) return;
          if (phase === 'followup') {
            add(current, 'assistant', result.reply);
            delete current.followupRequest;
            current.status = current.revisions.length ? 'ready' : 'discussion';
          } else if (phase === 'plan' || result.question) {
            if (result.question) {
              current.status = 'question';
              add(current, 'assistant', speech(result.question));
            } else {
              Object.assign(current.brief, { goal: result.goal, format: result.format, teaching: result.teaching });
              current.status = 'planned';
              add(current, 'assistant', speech(`I’ll build a ${current.brief.minutes}-minute lesson. Goal: ${result.goal} Format: ${result.format}.`));
            }
          } else {
            const site = result.site;
            const document = site ? {
              title: site.title, media: Object.keys(site.media).map(kind => ({ kind })),
            } : validateLesson(result);
            const revision = { id: randomUUID(), number: current.revisions.length + 1,
              minutes: current.brief.minutes, assets: {}, document, teaching: current.brief.teaching,
              publishWhenReady: current.brief.autoPublish,
              ...(site && { site: site.html, scenes: site.scenes }) };
            if (site) {
              for (const [kind, data] of Object.entries(site.media)) {
                insertMedia.run(current.id, revision.id, kind, data);
                revision.assets[kind] = 'ready';
              }
            }
            if (agent.mode === 'starter') {
              for (const { kind } of document.media) {
                insertMedia.run(current.id, revision.id, kind, readFileSync(new URL(`../demo/${fileFor[kind]}`, import.meta.url)));
                revision.assets[kind] = 'ready';
              }
            }
            current.revisions.push(revision);
            current.status = 'ready';
            if (current.brief.autoPublish) {
              try {
                promote(current, revision);
                add(current, 'assistant', speech('The lesson is live.'));
              } catch (error) {
                if (!(error instanceof InputError)) throw error;
                add(current, 'assistant', `The revision is ready for preview. ${error.message}`);
              }
            } else {
              add(current, 'assistant', speech('The draft is ready to preview.'));
            }
          }
          current.job = null;
          if (phase !== 'followup' && current.status === 'ready' && current.taskProgress === 'saving') {
            current.taskProgress = 'checked';
          } else {
            delete current.taskProgress;
          }
          put(current);
          return phase !== 'followup' && current.status === 'ready' ? current.revisions.at(-1) : undefined;
        });
        if (madeRevision && renderer) {
          for (const { kind } of madeRevision.document.media) {
            if (renderer.supports(kind) && madeRevision.assets[kind] !== 'ready') {
              operations.renderMedia({ id: lesson.id, revision: madeRevision.id, kind });
            }
          }
        }
      } catch (error) {
        const current = get(lesson.id);
        if (current.job !== job) return;
        current.status = 'failed';
        current.failedPhase = phase;
        delete current.taskProgress;
        current.job = null;
        add(current, 'assistant', error instanceof InputError ? error.message : 'The teaching agent returned an incomplete result. Retry this request.');
        put(current);
        if (!(error instanceof InputError)) console.error(error.message);
      }
    })();
    return view(lesson);
  }

  const operations = {
    remainingRequests,
    owns: (id, user = null) => Boolean(owns.get(String(id), workspace, user, user)),
    list(args = {}, user = null) {
      return { lessons: catalog.all(workspace, user, user, Number(args.trash === true)).map(({ slug, request, title, published, latestRevision, ...lesson }) => ({
        ...lesson,
        title: title || request?.replace(/\s+/g, ' ').slice(0, 120) || 'Untitled lesson',
        creatorPath: lesson.trashedAt ? null : `/?lesson=${lesson.id}`,
        latestRevision,
        previewPath: latestRevision && !lesson.trashedAt ? `/preview/${lesson.id}/${latestRevision}` : null,
        publishedPath: published ? `/l/${slug}` : null,
        hasDraft: Boolean(latestRevision && latestRevision !== published),
      })) };
    },
    create(args, user = null) {
      const now = new Date().toISOString();
      const newLesson = { id: randomUUID(), slug: randomBytes(16).toString('hex'), status: 'new',
        brief: { minutes: duration(args.minutes), request: '', autoPublish: publishing && args.autoPublish !== false,
          model: buildModel(args.model) },
        messages: [], sources: [], revisions: [], thread: null, published: null, createdAt: now, updatedAt: now };
      db.prepare('INSERT INTO lessons (id, slug, state, workspace, created_by) VALUES (?, ?, ?, ?, ?)')
        .run(newLesson.id, newLesson.slug, JSON.stringify(newLesson), workspace, user);
      return view(newLesson);
    },
    inspect: args => view(get(args.id), args.includeSources === true),
    async source(args) {
      const lesson = get(args.id);
      idle(lesson);
      const name = string(args.name, 'Source name', 180);
      const text = string(args.text, 'Source text', 30_000);
      const sources = lesson.sources.filter(source => source.name !== name);
      if (sources.length >= 5) throw new InputError('Attach up to five sources.');
      lesson.sources = [...sources, { name, text }];
      if (lesson.status === 'planned') {
        lesson.status = 'question';
        add(lesson, 'assistant', 'The source is attached. Send a message to update the lesson plan.');
      }
      put(lesson);
      return agent.github ? operations.syncRepository(args) : view(lesson);
    },
    async syncRepository(args) {
      const lesson = get(args.id);
      idle(lesson);
      if (!agent.github) throw new InputError('GitHub sync is not configured.', 409);
      lesson.repository = { ...lesson.repository, status: 'syncing', message: undefined };
      put(lesson);
      let result;
      try {
        result = await agent.syncRepository(lesson, project => {
          put({ ...get(lesson.id), project });
        });
      } catch {
        result = { status: 'failed',
          message: 'GitHub sync failed. Your source is saved privately. Retry GitHub sync.' };
      }
      const current = get(lesson.id);
      current.repository = { ...current.repository, ...result };
      put(current);
      return view(current);
    },
    message(args) {
      const lesson = get(args.id);
      idle(lesson);
      const text = string(args.text, 'Message', 4000);
      const model = buildModel(args.model);
      if (model !== undefined) lesson.brief.model = model;
      lesson.brief.request = text;
      delete lesson.brief.goal;
      delete lesson.brief.format;
      delete lesson.brief.teaching;
      if (typeof args.autoPublish === 'boolean') lesson.brief.autoPublish = publishing && args.autoPublish;
      if (/\b(?:keep (?:it|this) (?:as )?a draft|do not publish|don['’]t publish|draft only)\b/i.test(text)) {
        lesson.brief.autoPublish = false;
      }
      add(lesson, 'user', text);
      return startJob(lesson, agent.fileTasks ? 'task' : 'plan');
    },
    followup(args) {
      const lesson = get(args.id);
      idle(lesson);
      if (!agent.fileTasks || !lesson.thread) throw new InputError('This lesson has no T3 thread to continue.', 409);
      lesson.followupRequest = string(args.text, 'Follow-up', 4000);
      add(lesson, 'user', lesson.followupRequest);
      return startJob(lesson, 'followup');
    },
    retry(args) {
      const lesson = get(args.id);
      if (lesson.status !== 'failed' || !lesson.brief.request) {
        throw new InputError('There’s no failed lesson step to retry.', 409);
      }
      const phase = lesson.failedPhase === 'followup' ? 'followup'
        : agent.fileTasks ? 'task' : lesson.failedPhase || (lesson.brief.goal ? 'build' : 'plan');
      return startJob(lesson, phase, { retry: true });
    },
    build(args) {
      const lesson = get(args.id);
      idle(lesson);
      if (lesson.status !== 'planned' && !(lesson.status === 'failed' && lesson.brief.goal)) {
        throw new InputError('Agree on a lesson goal and format before building.', 409);
      }
      if (args.autoPublish === false) lesson.brief.autoPublish = false;
      return startJob(lesson, agent.fileTasks ? 'task' : 'build');
    },
    preview(args) {
      const lesson = get(args.id);
      const rev = revisionFor(lesson, args.revision ?? lesson.revisions.at(-1)?.id);
      return { path: `/preview/${lesson.id}/${rev.id}` };
    },
    publish(args) {
      const lesson = get(args.id);
      promote(lesson, revisionFor(lesson, args.revision ?? lesson.revisions.at(-1)?.id));
      put(lesson);
      return view(lesson);
    },
    unpublish(args) {
      const lesson = get(args.id);
      clearPublication(lesson);
      put(lesson);
      return view(lesson);
    },
    trash(args) {
      const lesson = get(args.id);
      idle(lesson);
      clearPublication(lesson);
      lesson.trashedAt = new Date().toISOString();
      put(lesson);
      return { id: lesson.id, trashedAt: lesson.trashedAt };
    },
    restoreFromTrash(args) {
      const lesson = lessonFor(select, args.id);
      if (!lesson.trashedAt) throw new InputError('That lesson is already in the library.', 409);
      delete lesson.trashedAt;
      put(lesson);
      return { id: lesson.id };
    },
    deleteFromTrash(args) {
      return transact(() => {
        const lesson = lessonFor(select, args.id);
        if (!lesson.trashedAt) throw new InputError('Move the lesson to Trash before deleting it.', 409);
        if (args.confirm !== lesson.id) throw new InputError('Confirm permanent deletion for this lesson.', 400);
        deleteMedia.run(lesson.id);
        deleteLesson.run(lesson.id);
        agent.deleteTeachingInputs?.(lesson.id);
        return { id: lesson.id };
      });
    },
    restore(args) {
      const lesson = get(args.id);
      const revision = revisionFor(lesson, args.revision);
      if (!revision.publishedAt) throw new InputError('Choose a previously published revision.', 409);
      promote(lesson, revision);
      put(lesson);
      return view(lesson);
    },
    renderMedia(args) {
      const lesson = get(args.id);
      const revision = revisionFor(lesson, args.revision);
      if (!revision.document.media.some(item => item.kind === args.kind)) {
        throw new InputError('This revision has no matching media slot.');
      }
      if (['pending', 'ready'].includes(revision.assets[args.kind])) return view(lesson);
      revision.assets[args.kind] = 'pending';
      const local = renderer?.supports(args.kind);
      const token = randomUUID();
      if (local) (revision.renderJobs ??= {})[args.kind] = token;
      put(lesson);
      if (local) {
        const finish = buffer => {
          if (select.get(lesson.id, workspace)) operations.attachMedia({ ...args, token }, buffer);
        };
        void renderer.render(args.kind, revision.document).then(finish, error => {
          console.error('Media render failed:', error.message);
          finish(null);
        }).catch(error => console.error(error.message));
      }
      return view(lesson);
    },
    attachMedia(args, buffer) {
      return transact(() => {
        const lesson = lessonFor(select, args.id);
        const revision = revisionFor(lesson, args.revision);
        if (lesson.trashedAt && (!args.token || args.token !== revision.renderJobs?.[args.kind])) {
          throw new InputError('Lesson not found.', 404);
        }
        if (!revision.document.media.some(item => item.kind === args.kind) ||
          revision.assets[args.kind] !== 'pending') {
          throw new InputError('Request media for this revision before attaching it.', 409);
        }
        if (revision.renderJobs?.[args.kind] && args.token !== revision.renderJobs[args.kind]) {
          throw new InputError('The local renderer owns this media job.', 409);
        }
        if (revision.renderJobs) delete revision.renderJobs[args.kind];
        if (buffer) insertMedia.run(lesson.id, revision.id, args.kind, buffer);
        revision.assets[args.kind] = buffer ? 'ready' : 'failed';
        if (buffer && revision.publishWhenReady && lesson.revisions.at(-1) === revision &&
            ['ready', 'responding'].includes(lesson.status) && revision.document.media.every(item =>
              !item.required || revision.assets[item.kind] === 'ready')) {
          try {
            promote(lesson, revision);
            add(lesson, 'assistant', speech('The lesson is live.'));
          } catch (error) {
            if (!(error instanceof InputError)) throw error;
            revision.publishWhenReady = false;
          }
        }
        put(lesson);
        return view(lesson);
      });
    },
    publicPage(slug) {
      const lesson = activeLesson(lessonFor(lookup, slug));
      const rev = revisionFor(lesson, lesson.published);
      const base = `/l/${slug}/media/${rev.id}`;
      return rev.site ? { html: renderSite(rev.site, base), mediaPath: base + '/' }
        : { html: lessonHtml(rev.document, rev.minutes, rev.assets, base) };
    },
    previewPage(id, revision) {
      const lesson = get(id);
      const rev = revisionFor(lesson, revision);
      const base = `/preview/${id}/${revision}/media`;
      return rev.site ? { html: renderSite(rev.site, base), mediaPath: base + '/' }
        : { html: lessonHtml(rev.document, rev.minutes, rev.assets, base, 'Preview') };
    },
    publicAsset(slug, revision, kind) {
      const lesson = activeLesson(lessonFor(lookup, slug));
      if (lesson.published !== revision) throw new InputError('Media not found.', 404);
      return this.asset(lesson.id, revision, kind);
    },
    asset(id, revision, kind) {
      if (!Object.hasOwn(mediaTypes, kind)) throw new InputError('Media not found.', 404);
      get(id);
      const row = media.get(id, revision, kind);
      if (!row) throw new InputError('Media not found.', 404);
      return row.data;
    },
    close: () => db.close(),
  };
  return operations;
}
