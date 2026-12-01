import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { InputError, starterGoal, starterLesson } from './lesson.js';

import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createRepository } from './repository.js';
import { lessonHtml } from './render.js';
import { readSite } from './site.js';
import { createProjects, t3Environment } from './projects.js';
import { createTeaching, writeTeachingInputs } from './teaching.js';

const stoppedTask = 'The T3 task stopped before finishing the lesson. Open the task or retry.';
const stoppedStatuses = ['failed', 'interrupted', 'cancelled', 'rolled_back'];
const finalFollowup = /^<studio-reply>\s*([\s\S]*?)\s*<\/studio-reply>$/;
const replyFor = (messages, runId) => messages?.findLast(message => message.role === 'assistant' &&
  message.runId === runId && typeof message.text === 'string' && message.text.trim())?.text.trim();

function followupStatus(thread, runId, reply) {
  if (thread?.activeRunId === runId) return 'running';
  if (thread?.latestRunId === runId) return thread.activeRunId ? 'queued' : thread.status;
  if (finalFollowup.exec(reply)?.[1]) return 'completed';
  if (reply) return 'unconfirmed';
}

function runCli(binary, args, prompt) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { env: t3Environment(), signal: AbortSignal.timeout(10 * 60_000) });
    let output = '';
    child.stdin.on('error', () => {});
    child.stderr.resume();
    child.on('error', reject);
    child.stdout.setEncoding('utf8').on('data', chunk => {
      output += chunk;
      if (output.length > 250_000) child.kill();
    });
    child.on('close', () => {
      try { resolve(JSON.parse(output)); }
      catch { reject(new Error('T3 Code returned no complete reply.')); }
    });
    child.stdin.end(prompt);
  });
}

export function createAgent({
  project = process.env.T3_PROJECT,
  baseRef = process.env.T3_WORKTREE_BASE,
  directory = process.env.T3_LESSON_PROJECTS_DIR || join(process.env.STUDIO_DATA || '.lesson-studio', 'repos'),
  binary = process.env.T3_BIN || 't3',
  teaching = createTeaching(),
  provider = process.env.T3_PROVIDER,
  model = process.env.T3_MODEL,
  buildModels = process.env.T3_BUILD_MODELS?.split(',') ??
    (provider === 'codex_cliproxy' && model === 'gpt-6.1-terra' ? ['gpt-6-luna', 'gpt-6.2-sol'] : []),
  effort = process.env.T3_REASONING_EFFORT,
  inputDirectory = join(dirname(directory || '.lesson-studio/repos'), 'teaching-inputs'),
  manim = process.env.MANIM_PYTHON,
  github = createRepository(),
  pollMs = 2000,
} = {}) {
  if (project && !baseRef) throw new Error('Set T3_WORKTREE_BASE for isolated lesson threads.');
  if (Boolean(provider) !== Boolean(model)) throw new Error('Set T3_PROVIDER and T3_MODEL together.');
  const models = project && model ? [...new Set([model, ...buildModels.map(item => item.trim()).filter(Boolean)])] : [];
  const projects = createProjects({ project, baseRef, directory, binary });
  async function sync(lesson, workspace, artifact) {
    if (!github) return undefined;
    try { return await github.sync(lesson, workspace, artifact); }
    catch (error) {
      return { status: 'failed', message: error instanceof InputError ? error.message : 'GitHub sync failed.' };
    }
  }
  return {
    mode: project ? 't3' : 'starter',
    model: project ? model : undefined,
    models,
    fileTasks: Boolean(project),
    github: Boolean(project && github),
    deleteTeachingInputs(id) {
      if (project && /^[a-f\d-]{36}$/.test(id)) {
        rmSync(join(inputDirectory, id), { recursive: true, force: true });
      }
    },
    async syncRepository(lesson, onProject) {
      const workspace = await projects.forLesson(lesson);
      onProject(workspace);
      const revision = lesson.revisions.at(-1);
      const html = revision?.site ?? (revision
        ? lessonHtml(revision.document, revision.minutes, revision.assets, '.')
          .replaceAll('./video"', './video.mp4"').replaceAll('./audio"', './audio.mp3"')
        : undefined);
      return sync(lesson, workspace, html ? { html, scenes: revision.scenes } : undefined);
    },
    async respond(phase, lesson, onThread, onProject, onRepository = () => {},
      { retry = false, onProgress = () => {}, readPriorMedia } = {}) {
      if (!project) {
        if (phase === 'build') return starterLesson(lesson.brief);
        if (!lesson.revisions.length && !/photosynthesi|plants? (build|gain|grow)|plant mass/i.test(lesson.brief.request)) {
          return { question: 'This local run has the plant-growth starter lesson. Try “How do plants build mass?” or connect T3 Code for a new topic.' };
        }
        if (lesson.revisions.length && !/easier|practi[cs]e|exampl/i.test(lesson.brief.request)) {
          return { question: 'This local starter supports adding an easier worked example or practice. Connect T3 Code to make other edits.' };
        }
        return { goal: starterGoal,
          format: lesson.revisions.length ? 'add an easier bean plant example and a prediction exercise'
            : 'a worked example, an interactive diagram, a short clip, and a quiz' };
      }
      const following = phase === 'followup';
      const buildModel = lesson.brief.model ?? model;
      if (!following && buildModel && !models.includes(buildModel)) {
        throw new InputError('This build model is unavailable. Choose another model and send a new request.', 409);
      }
      const workspace = following ? null : await projects.forLesson(lesson);
      if (workspace) {
        onProject(workspace);
        const receipt = await sync(lesson, workspace);
        if (receipt) onRepository(receipt);
      }
      const inheritedPage = lesson.revisions.at(-1)?.site ?? (workspace?.dedicated
        ? await readFile(join(workspace.address, 'site/index.html'), 'utf8').catch(error => {
          if (error.code !== 'ENOENT') throw error;
        }) : undefined);
      const show = id => runCli(binary, ['thread', 'show', id, '--messages', following ? '6' : '0', '--json']);
      let launch;
      if (retry && lesson.thread && (following ? lesson.runId : lesson.messages.at(-1)?.text === stoppedTask)) {
        const { thread: previous, messages } = await show(lesson.thread);
        const runId = following ? lesson.runId : previous?.latestRunId;
        const reply = following ? replyFor(messages, runId) : undefined;
        const status = following ? followupStatus(previous, runId, reply) : previous?.status;
        const resume = following ? !stoppedStatuses.includes(status) && (status !== 'completed' || reply)
          : previous?.activeRunId || status === 'completed';
        if (runId && resume) {
          launch = { threadId: lesson.thread, runId, link: previous?.link || lesson.threadLink };
        } else if (following) {
          onThread(lesson.thread, previous?.link || lesson.threadLink, undefined);
        }
      }
      if (!launch && following) {
        const inputs = await writeTeachingInputs(inputDirectory, lesson);
        const sent = await runCli(binary, ['thread', 'send', lesson.thread, '-', '--json'],
          teaching.followup(lesson.followupRequest, inputs));
        launch = { ...sent, threadId: lesson.thread, link: sent.link || lesson.threadLink };
      }
      if (!launch) {
        const launchModel = buildModel ? ['--provider', provider, '--model', buildModel] : [];
        if (buildModel && effort) launchModel.push('--option', 'reasoningEffort=' + effort);
        const inputs = await writeTeachingInputs(inputDirectory, lesson);
        const prompt = teaching.task(lesson, workspace, inputs, manim);
        launch = await runCli(binary, ['thread', 'start', workspace.address, '-', '--title',
          `Lesson ${lesson.id.slice(0, 8)} · task ${lesson.revisions.length + 1}`, '--worktree',
          workspace.baseRef, '--json', ...launchModel], prompt);
      }
      if (typeof launch.threadId !== 'string' || typeof launch.runId !== 'string') {
        throw new InputError('T3 Code did not start a lesson task. Retry this request.', 502);
      }
      let link = launch.link;
      onThread(launch.threadId, link, launch.runId);
      if (!following) onProgress('drafting');

      const deadline = Date.now() + 10 * 60_000;
      while (Date.now() < deadline) {
        const { thread, messages = [] } = await show(launch.threadId);
        if (thread?.link && thread.link !== link) {
          link = thread.link;
          onThread(launch.threadId, link, launch.runId);
        }
        const reply = following ? replyFor(messages, launch.runId) : undefined;
        const status = following ? followupStatus(thread, launch.runId, reply)
          : thread?.latestRunId === launch.runId ? thread.status : undefined;
        if (following && status === 'completed') {
          const answer = finalFollowup.exec(reply)?.[1] ?? reply;
          if (answer) return { reply: answer };
          onThread(launch.threadId, link, undefined);
          throw new InputError('T3 finished without a reply. Open the thread or retry.', 502);
        }
        if (status === 'unconfirmed') {
          throw new InputError('T3 moved to another turn before Mentora could confirm your reply. Open the thread to check it.', 409);
        }
        if (status === 'completed' && !thread.activeRunId) {
          if (buildModel && thread.model !== buildModel) throw new InputError('T3 ran the lesson with a different model.', 502);
          if (!thread.worktreePath) throw new InputError('T3 did not return a lesson worktree.', 502);
          onProgress('checking');
          const result = await readSite(thread.worktreePath, lesson.sources, inheritedPage, readPriorMedia);
          if (result.site) {
            onProgress('saving');
            const saved = await sync(lesson, workspace, result.site);
            if (saved) onRepository(saved);
          }
          return result;
        }
        if (stoppedStatuses.includes(status)) {
          if (following) onThread(launch.threadId, link, undefined);
          throw new InputError(stoppedTask, 502);
        }
        await delay(pollMs);
      }
      throw new InputError('The T3 task is taking longer than expected. Open the task to check its progress.', 504);
    },
  };
}
