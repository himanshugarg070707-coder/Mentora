import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { get } from 'node:http';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../server.js';
import { createAgent } from '../lib/agent.js';
import { InputError, starterLesson } from '../lib/lesson.js';
import { createStudio } from '../lib/studio.js';
import { readSite } from '../lib/site.js';

async function fixture(t, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'lesson-studio-test-'));
  const app = createApp({ filename: join(dir, 'studio.sqlite'), secret: 'test-key',
    voice: { stt: false, tts: false }, agent: createAgent({ project: '' }), ...options });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const url = 'http://127.0.0.1:' + app.server.address().port;
  t.after(async () => {
    app.server.close();
    await once(app.server, 'close');
    app.studio.close();
    await rm(dir, { recursive: true, force: true });
  });
  const request = (path, options) => fetch(url + path, options);
  async function body(path, input, expected = 200) {
    const response = await request(path, { method: 'POST', headers: {
      Authorization: 'Bearer test-key', 'Content-Type': 'application/json',
    }, body: JSON.stringify(input) });
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    return result;
  }
  const op = (name, args, expected) => body('/api/' + name, args, expected);
  async function inspect(id, condition) {
    for (let attempt = 0; attempt < 50; attempt++) {
      const state = await op('inspect', { id });
      if (condition(state)) return state;
      await delay(20);
    }
    assert.fail('Timed out waiting for lesson state.');
  }
  const requestHost = (host, path, headers) => new Promise((resolve, reject) => {
    get(url + path, { headers: { Host: host, ...headers } }, res => {
      res.resume();
      resolve(res.statusCode);
    }).on('error', reject);
  });
  return { request, requestHost, op, body, inspect, studio: app.studio };
}

test('the compiled creator and its assets require creator access', async t => {
  const { request } = await fixture(t);
  const auth = { Authorization: 'Bearer test-key' };
  const page = await request('/', { headers: auth });
  assert.equal(page.status, 200);
  assert.match(page.headers.get('Content-Security-Policy'), /font-src 'self'/);
  const html = await page.text();
  const script = html.match(/<script[^>]+src="(\/creator\/assets\/[^"]+\.js)"/)?.[1];
  const stylesheet = html.match(/<link rel="stylesheet"[^>]+href="(\/creator\/assets\/[^"]+\.css)"/)?.[1];
  assert.ok(script && stylesheet);
  assert.equal((await request(script)).status, 401);
  assert.match((await request(script, { headers: auth })).headers.get('Content-Type'), /^text\/javascript/);
  const css = await (await request(stylesheet, { headers: auth })).text();
  const font = css.match(/\/creator\/assets\/[\w-]+\.woff2/)?.[0];
  assert.ok(font);
  assert.equal((await request(font, { headers: auth })).headers.get('Content-Type'), 'font/woff2');
  assert.equal((await request('/creator/assets/missing.js', { headers: auth })).status, 404);
});

test('the demo collection serves three public lessons and their local assets', async t => {
  const { request } = await fixture(t);
  const collection = await request('/demos');
  assert.equal(collection.status, 200);
  assert.match(collection.headers.get('Content-Security-Policy'), /form-action 'none'/);
  const catalog = await collection.text();
  for (const path of ['/demo', '/demo/calculator', '/demo/archive']) {
    assert.ok(catalog.includes('href="' + path + '"'));
    const lesson = await request(path);
    assert.equal(lesson.status, 200, path);
    assert.match(await lesson.text(), /15[ -]min/);
  }
  const engine = await request('/demo/calculator/engine.js');
  assert.match(engine.headers.get('Content-Type'), /^text\/javascript/);
  const scan = await request('/demo/archive/file-print.webp');
  assert.equal(scan.headers.get('Content-Type'), 'image/webp');
  const logo = await readFile(new URL('../web/favicon.png', import.meta.url));
  const demoMark = await request('/demo/mark.png');
  const creatorMark = await request('/lesson-studio.png', { headers: { Authorization: 'Bearer test-key' } });
  for (const image of [demoMark, creatorMark]) {
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('Content-Type'), 'image/png');
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), logo);
  }
});

test('the team pilot shares five Terra or Luna requests and requires a manual refill', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'lesson-studio-pilot-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const filename = join(dir, 'team.sqlite');
  const terra = 'gpt-6.1-terra';
  const luna = 'gpt-6-luna';
  const calls = [];
  const agent = {
    mode: 't3', fileTasks: true, github: false, model: terra, models: [terra, luna],
    async respond(phase, lesson, onThread) {
      calls.push([phase, lesson.brief.model ?? terra]);
      onThread('private-task', 'https://example.test/private-task', 'run');
      return { site: { title: 'Team test', html: '<!doctype html><html><head><title>Team test</title></head><body>Test</body></html>', media: {} } };
    },
  };
  assert.throws(() => createApp({ filename, pilot: true, agent: { ...agent, models: [terra, luna, 'gpt-6.2-sol'] } }),
    /Terra and Luna only/);
  const { request, op, inspect } = await fixture(t, { filename, pilot: true, publishing: true, agent });
  const auth = { Authorization: 'Bearer test-key' };
  const configuration = async () => (await request('/api/config', { headers: auth })).json();
  assert.deepEqual((await configuration()).models, [terra, luna]);
  assert.equal((await configuration()).publishing, false);
  assert.equal((await configuration()).requestsRemaining, 5);
  await op('create', { model: 'gpt-6.2-sol' }, 400);
  const attempts = await Promise.all(Array.from({ length: 6 }, (_, index) =>
    op('create', { model: index % 2 ? luna : terra })));
  const requestBuild = ({ id }) => request('/api/message', {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, text: 'Teach a sample topic', autoPublish: true }),
  });
  const responses = await Promise.all(attempts.map(requestBuild));
  assert.equal(responses.filter(response => response.status === 200).length, 5);
  assert.equal(responses.filter(response => response.status === 429).length, 1);
  const denied = attempts[responses.findIndex(response => response.status === 429)];
  assert.equal((await op('inspect', { id: denied.id })).messages.length, 0);
  assert.equal(calls.length, 5);
  assert.ok(calls.some(([, model]) => model === terra) && calls.some(([, model]) => model === luna));
  assert.equal((await configuration()).requestsRemaining, 0);

  const first = attempts[responses.findIndex(response => response.status === 200)];
  const ready = await inspect(first.id, lesson => lesson.status === 'ready');
  assert.equal(ready.published, null);
  assert.equal(ready.canDiscuss, false);
  assert.equal(ready.threadLink, undefined);
  const { path } = await op('preview', { id: ready.id });
  assert.equal((await request(path, { headers: auth })).status, 200);
  await op('followup', { id: ready.id, text: 'Another request' }, 403);
  await op('publish', { id: ready.id }, 403);
  assert.equal((await request('/admin', { headers: auth })).status, 403);

  const reopened = createStudio(filename, agent, null, { publishing: false, pilot: true });
  assert.equal(reopened.remainingRequests(), 0);
  reopened.close();
  const refill = () => execFileSync(process.execPath, [
    '--disable-warning=ExperimentalWarning', new URL('../scripts/pilot-quota.mjs', import.meta.url).pathname,
    'refill', filename,
  ], { encoding: 'utf8' });
  assert.match(refill(), /Added five requests/);
  assert.match(refill(), /current batch still has requests left/);
  assert.equal((await configuration()).requestsRemaining, 5);
  assert.equal((await requestBuild(denied)).status, 200);
  assert.equal((await configuration()).requestsRemaining, 4);
  await inspect(denied.id, lesson => lesson.status === 'ready');
});

test('Mentora renders Mermaid diagrams and highlights creator code blocks', async t => {
  const source = 'flowchart TD\nA[Leaf] --> B[Cellulose]';
  const { request, op, inspect } = await fixture(t, {
    agent: { mode: 't3', fileTasks: true, async respond() {
      return { site: { title: 'Carbon flow', media: {}, scenes: [], html:
        '<!doctype html><html><head><title>Carbon flow</title></head><body>' +
        '<pre><code class="language-mermaid">flowchart TD\nA[Leaf] --&gt; B[Cellulose]</code></pre>' +
        '<pre class="mermaid">Invalid source</pre><pre><code>ordinary code</code></pre></body></html>' } };
    } },
  });
  const reply = await op('diagram', { source });
  const image = reply.image;
  assert.match(image, /^data:image\/svg\+xml;base64,/);
  assert.match(Buffer.from(image.split(',')[1], 'base64').toString(), /<svg[\s\S]*Cellulose/);
  assert.deepEqual(await op('diagram', { source: 'Invalid source' }), { image: null });
  const code = 'const leaf = "carbon";\nconsole.log(leaf);';
  const { lines } = await op('highlight', { source: code, language: 'js' });
  assert.equal(lines.map(line => line.map(token => token.text).join('')).join('\n'), code);
  assert.ok(new Set(lines.flat().map(({ color }) => color)).size > 1);
  assert.deepEqual(await op('highlight', { source: code, language: 'unknown' }), { lines: null });

  const demo = await request('/demo');
  assert.match(demo.headers.get('Content-Security-Policy'), /img-src 'self' data:/);
  const demoPage = await demo.text();
  assert.match(demoPage, /<img src="data:image\/svg\+xml;base64,/);
  const chapterPath = demoPage.match(/<track kind="chapters"[^>]+src="([^"]+)"/)?.[1];
  assert.ok(chapterPath);
  const chapters = await request(chapterPath);
  assert.equal(chapters.status, 200);
  assert.match(chapters.headers.get('Content-Type'), /^text\/vtt/);
  assert.match(await chapters.text(), /^WEBVTT\b/);

  const { id } = await op('create', {});
  await op('message', { id, text: 'Show where carbon goes.' });
  const lesson = await inspect(id, state => state.status === 'ready');
  const live = await request(lesson.publishedPath);
  const page = await live.text();
  assert.match(page, /<img src="data:image\/svg\+xml;base64,/);
  assert.match(page, /View Mermaid diagram source/);
  assert.match(page, /<pre class="mermaid">Invalid source<\/pre>/);
  assert.match(page, /<pre><code>ordinary code<\/code><\/pre>/);
  assert.match(live.headers.get('Content-Security-Policy'), /sandbox allow-scripts/);
});

test('creator and MCP share a same-URL lesson lifecycle', async t => {
  const { request, body, op, inspect } = await fixture(t);
  assert.equal((await request('/')).status, 401);
  assert.equal((await request('/demo')).status, 200);
  const rpc = (method, params) => body('/mcp', { jsonrpc: '2.0', id: 1, method, params });
  const handshake = await rpc('initialize', { protocolVersion: '2025-11-25' });
  assert.equal(handshake.result.protocolVersion, '2025-11-25');
  const tools = (await rpc('tools/list')).result.tools;
  assert.ok(tools.some(tool => tool.name === 'lesson_render_media'));
  const tool = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result.structuredContent;
  const { id } = await tool('lesson_create', { minutes: 5 });
  const file = { id, name: 'private-notes.md', text: 'Confidential source with an ampersand & an angle bracket <.' };
  await op('source', file);
  assert.deepEqual((await op('inspect', { id })).sources, [{ name: file.name }]);
  assert.equal((await tool('lesson_inspect', { id, includeSources: true })).sources[0].text, file.text);
  await op('build', { id }, 409);
  await op('message', { id, text: 'How do plants build mass?' });
  const plan = await inspect(id, state => state.status === 'planned');
  assert.match(plan.brief.goal, /dry plant matter/);
  assert.match(plan.messages.at(-1).text, /<speak>/);
  await tool('lesson_build', { id });
  const first = await inspect(id, state => state.status === 'ready');
  const live = first.publishedPath;
  assert.match(live, /^\/l\/[a-f0-9]{32}$/);
  const page = await (await request(live)).text();
  assert.match(page, /How plants build mass/);
  assert.match(page, /data-correct="true"/);
  assert.ok(!page.includes('Confidential source'));
  const asset = await request(`${live}/media/${first.published}/video`, { headers: { Range: 'bytes=0-31' } });
  assert.equal(asset.status, 206);
  assert.equal((await asset.arrayBuffer()).byteLength, 32);

  await op('message', { id, text: 'Add an easier worked example and keep it as a draft.' });
  await inspect(id, state => state.status === 'planned');
  await op('build', { id });
  const second = await inspect(id, state => state.revisions.length === 2);
  const revision = second.revisions[1].id;
  assert.equal(second.published, first.published);
  assert.equal(await (await request(live)).text(), page);
  const { path } = await tool('lesson_preview', { id, revision });
  assert.equal((await request(path)).status, 401);
  assert.match(await (await request(path, { headers: { Authorization: 'Bearer test-key' } })).text(), /bean plant/);
  const publish = await tool('lesson_publish', { id, revision });
  assert.equal(publish.publishedPath, live);
  assert.match(await (await request(live)).text(), /Try it with a bean plant/);
  await tool('lesson_restore', { id, revision: first.published });
  assert.equal(await (await request(live)).text(), page);
  await tool('lesson_unpublish', { id });
  assert.equal((await request(live)).status, 404);
  assert.equal((await request(`${live}/media/${first.published}/video`)).status, 404);
});

test('required checks gate publishing and late media stays with its own revision', async t => {
  const jobs = [];
  const renderer = { supports: kind => kind === 'video',
    render: () => new Promise(resolve => jobs.push(resolve)) };
  const agent = { mode: 'test', async respond(phase, lesson) {
    if (phase === 'plan') return { goal: 'Follow the carbon', format: 'Interactive trace' };
    const document = starterLesson(lesson.brief);
    document.media[0].required = lesson.revisions.length === 0;
    return document;
  } };
  const { request, op, inspect } = await fixture(t, { agent, renderer });
  const { id } = await op('create', { minutes: 17 });
  const build = async (text, revisionCount) => {
    await op('message', { id, text });
    await inspect(id, state => state.status === 'planned');
    await op('build', { id });
    return inspect(id, state => state.revisions.length === revisionCount && state.revisions.at(-1).assets.video === 'pending');
  };
  const first = await build('Teach plant growth.', 1);
  const firstRev = first.revisions[0].id;
  assert.equal(first.publishedPath, null);
  await op('publish', { id }, 409);
  const second = await build('Add a simpler example.', 2);
  const live = second.publishedPath;
  const secondRev = second.published;
  assert.equal(secondRev, second.revisions[1].id);
  assert.match(await (await request(live)).text(), /Media is being prepared/);
  const video = await readFile(new URL('../demo/carbon.mp4', import.meta.url));
  jobs[0](video);
  await inspect(id, state => state.revisions[0].assets.video === 'ready');
  assert.equal((await request(`${live}/media/${firstRev}/video`)).status, 404);
  assert.equal((await request(`${live}/media/${secondRev}/video`)).status, 404);
  jobs[1](video);
  await inspect(id, state => state.revisions[1].assets.video === 'ready');
  assert.equal((await request(`${live}/media/${secondRev}/video`)).status, 200);
});

test('the publication check rejects literal private source text', async t => {
  const privateText = 'This private source includes quotes " and markup <script>.';
  const { op, inspect } = await fixture(t, {
    agent: { mode: 'test', async respond(phase, lesson) {
      if (phase === 'plan') return { goal: 'Follow the carbon', format: 'Interactive trace' };
      const document = starterLesson(lesson.brief);
      document.sections[0].paragraphs.push(privateText);
      return document;
    } },
  });
  const { id } = await op('create', {});
  await op('source', { id, name: 'private.md', text: privateText });
  await op('message', { id, text: 'Teach plant growth.' });
  await inspect(id, state => state.status === 'planned');
  await op('build', { id });
  const state = await inspect(id, state => state.status === 'ready');
  assert.equal(state.publishedPath, null);
  await op('publish', { id }, 409);
});

test('a dedicated learner host serves only the published lesson', async t => {
  const { requestHost, op, inspect } = await fixture(t, {
    creatorOrigin: 'https://lesson-studio.example', learnerOrigin: 'https://lessons.lesson-studio.example',
    learnerOriginKey: 'test-origin-key',
  });
  const learner = 'lessons.lesson-studio.example';
  const { id } = await op('create', {});
  await op('message', { id, text: 'How do plants build mass?' });
  await inspect(id, state => state.status === 'planned');
  await op('build', { id });
  const lesson = await inspect(id, state => state.status === 'ready');
  assert.equal(lesson.publishedUrl, 'https://lessons.lesson-studio.example' + lesson.publishedPath);
  assert.equal(await requestHost(learner, lesson.publishedPath), 404);
  const originHeaders = { 'X-Lesson-Origin-Key': 'test-origin-key' };
  assert.equal(await requestHost(learner, lesson.publishedPath, originHeaders), 200);
  assert.equal(await requestHost(learner, '/', originHeaders), 404);
  assert.equal(await requestHost(learner, '/mcp', originHeaders), 404);
  assert.equal(await requestHost(learner, '/demo', originHeaders), 404);
});

test('preview-only hosting keeps revisions available without promoting broken links', async t => {
  const { op, inspect } = await fixture(t, { publishing: false });
  const { id } = await op('create', { autoPublish: true });
  await op('message', { id, text: 'How do plants build mass?', autoPublish: true });
  await inspect(id, state => state.status === 'planned');
  await op('build', { id });
  const lesson = await inspect(id, state => state.status === 'ready');
  assert.equal(lesson.publishedPath, null);
  assert.match((await op('preview', { id })).path, /^\/preview\//);
  assert.match((await op('publish', { id }, 409)).error, /Public hosting is pending/);
});

test('retry resumes the failed phase with the original source and a single creator message', async t => {
  let attempts = 0;
  const { op, inspect } = await fixture(t, {
    agent: { mode: 'test', async respond(phase, lesson) {
      assert.equal(lesson.sources[0].text, 'Program storage notes.');
      if (++attempts === 1) throw new InputError('Fixture temporary error', 502);
      if (phase === 'plan') return { goal: 'Trace object lifetime', format: 'Worked C trace' };
      return starterLesson(lesson.brief);
    } },
  });
  const { id } = await op('create', { autoPublish: false });
  await op('source', { id, name: 'notes.md', text: 'Program storage notes.' });
  await op('message', { id, text: 'Trace a stack frame.' });
  await inspect(id, state => state.status === 'failed');
  await op('retry', { id });
  const revised = await inspect(id, state => state.status === 'planned');
  assert.equal(revised.messages.filter(message => message.role === 'user').length, 1);
  assert.deepEqual(revised.sources, [{ name: 'notes.md' }]);
  assert.match(revised.messages.at(-1).text, /^<speak>/);
});

test('artifact lessons retain their custom layout and protect private source receipts', async t => {
  const page = '<!doctype html><html><head><title>Custom board</title></head><body><main id="own-layout">Teach by moving pieces</main><script>window.lessonReady=true</script></body></html>';
  const { request, op, inspect } = await fixture(t, {
    agent: { mode: 't3', fileTasks: true, github: true,
      async respond(phase) {
        assert.equal(phase, 'task');
        return { site: { title: 'Custom board', html: page, media: {}, scenes: [] } };
      },
      async syncRepository() {
        return { status: 'synced', url: 'https://github.com/Nebula-Inc/lesson-fixture' };
      },
    },
  });
  const { id } = await op('create', {});
  const receipt = await op('source', { id, name: 'notes.md', text: 'The creator supplied this private text.' });
  assert.equal(receipt.repository.status, 'synced');
  const source = '/sources/' + id + '/0';
  assert.equal((await request(source)).status, 401);
  assert.equal(await (await request(source, { headers: { Authorization: 'Bearer test-key' } })).text(),
    'The creator supplied this private text.');
  await op('message', { id, text: 'Create a board.' });
  const state = await inspect(id, item => item.status === 'ready');
  const response = await request(state.publishedPath);
  assert.equal(await response.text(), page);
  const csp = response.headers.get('Content-Security-Policy');
  assert.match(csp, /sandbox allow-scripts/);
  assert.doesNotMatch(csp, /allow-same-origin/);
  const { path } = await op('preview', { id });
  assert.equal((await request(path)).status, 401);
  const preview = await request(path, { headers: { Authorization: 'Bearer test-key' } });
  assert.equal(await preview.text(), page);
  assert.match(preview.headers.get('Content-Security-Policy'), /sandbox allow-scripts/);
});

test('a creator can reload during a T3 follow-up without adding a revision', async t => {
  let complete;
  const reply = new Promise(resolve => { complete = resolve; });
  const html = '<!doctype html><html><head><title>Follow a name</title></head><body>Scope lookup</body></html>';
  const { op, inspect, studio } = await fixture(t, {
    agent: { mode: 't3', fileTasks: true, model: 'gpt-6.1-terra', models: ['gpt-6.1-terra', 'gpt-6.2-sol'],
      async respond(phase, lesson, onThread, onProject, _onRepository, options) {
        if (phase === 'followup') {
          assert.equal(lesson.thread, 'existing-thread');
          assert.equal(lesson.followupRequest, 'Give me a hint.');
          onThread(lesson.thread, lesson.threadLink, 'followup-run');
          options.onProgress('Provider output with a private source excerpt.');
          return reply;
        }
        assert.equal(lesson.brief.model, 'gpt-6.2-sol');
        onProject({ address: '/private/fixture-worktree' });
        onThread('existing-thread', 'https://app.t3.codes/threads/example', 'build-run');
        options.onProgress('saving');
        return { site: { title: 'Follow a name', html, media: {}, scenes: [] } };
      },
    },
  });
  const { id } = await op('create', {});
  await op('followup', { id, text: 'Give me a hint.' }, 409);
  await op('message', { id, text: 'Teach scope lookup.', model: 'unavailable-model' }, 400);
  await op('message', { id, text: 'Teach scope lookup.', model: 'gpt-6.2-sol' });
  const before = await inspect(id, lesson => lesson.status === 'ready');
  assert.deepEqual(before.taskProgress, { stage: 'checked', label: 'Lesson files checked' });
  assert.equal(before.canDiscuss, true);
  try {
    const started = await op('followup', { id, text: 'Give me a hint.' });
    assert.equal(started.status, 'responding');
    const reloaded = await inspect(id, lesson => lesson.status === 'responding');
    assert.equal(studio.inspect({ id }).runId, 'followup-run');
    assert.equal(reloaded.threadLink, before.threadLink);
    for (const field of ['runId', 'thread', 'project', 'job', 'followupRequest', 'taskProgress']) {
      assert.equal(Object.hasOwn(reloaded, field), false);
    }
    assert.equal(reloaded.brief.request, undefined);
    assert.doesNotMatch(JSON.stringify(reloaded), /private source excerpt|fixture-worktree/);
    await op('followup', { id, text: 'Send another message.' }, 409);
  } finally {
    complete({ reply: 'Start with the closest enclosing scope.' });
  }
  const after = await inspect(id, lesson => lesson.status === 'ready');
  assert.equal(after.messages.at(-1).text, 'Start with the closest enclosing scope.');
  assert.deepEqual(after.revisions, before.revisions);
  assert.equal(after.published, before.published);
  assert.equal(after.taskProgress, undefined);
});

test('a title-only revision publishes the prior checked video at the same lesson URL', async t => {
  const root = await mkdtemp(join(tmpdir(), 'lesson-media-revision-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'site'));
  const html = title => `<!doctype html><html><head><title>${title}</title></head><body><video src="./video.mp4"></video></body></html>`;
  const video = await readFile(new URL('../demo/carbon.mp4', import.meta.url));
  await writeFile(join(root, 'site/index.html'), html('A better title'));
  const { request, op, inspect } = await fixture(t, {
    agent: { mode: 't3', fileTasks: true,
      async respond(_phase, lesson, _thread, _project, _repository, { readPriorMedia }) {
        const prior = lesson.revisions.at(-1);
        if (prior) return readSite(root, lesson.sources, prior.site, readPriorMedia);
        return { site: { title: 'First title', html: html('First title'), media: { video }, scenes: [] } };
      },
    },
  });
  const { id } = await op('create', {});
  await op('message', { id, text: 'Make a video lesson.' });
  const before = await inspect(id, lesson => lesson.status === 'ready');
  await op('message', { id, text: 'Improve the title and retain the video.' });
  const after = await inspect(id, lesson => lesson.status === 'ready' && lesson.revisions.length === 2);
  assert.equal(after.publishedPath, before.publishedPath);
  const page = await (await request(after.publishedPath)).text();
  assert.match(page, /<title>A better title<\/title>/);
  assert.match(page, new RegExp(`/media/${after.published}/video`));
  const asset = await request(`${after.publishedPath}/media/${after.published}/video`);
  assert.equal(asset.status, 200);
  assert.deepEqual(Buffer.from(await asset.arrayBuffer()), video);
  assert.equal((await request(`${before.publishedPath}/media/${before.published}/video`)).status, 404);
});

test('the lesson library lists private summaries through the creator and MCP', async t => {
  const { request, requestHost, op, body, inspect } = await fixture(t, {
    creatorOrigin: 'https://lesson-studio.example', learnerOrigin: 'https://lessons.lesson-studio.example',
  });
  assert.equal((await request('/admin')).status, 401);
  assert.equal((await request('/api/list', { method: 'POST' })).status, 401);
  assert.equal(await requestHost('lessons.lesson-studio.example', '/admin'), 404);
  const auth = { Authorization: 'Bearer test-key' };
  const page = await request('/admin', { headers: auth });
  assert.match(await page.text(), /<h1>Lesson library<\/h1>/);
  assert.deepEqual(await op('list', {}), { lessons: [] });

  const { id } = await op('create', { minutes: 5 });
  await op('source', { id, name: 'private.md', text: 'Unpublished source content.' });
  await op('message', { id, text: 'How do plants build mass?' });
  await inspect(id, state => state.status === 'planned');
  await op('build', { id });
  const live = await inspect(id, state => state.status === 'ready');
  await op('message', { id, text: 'Add an easier worked example and keep it as a draft.' });
  await inspect(id, state => state.status === 'planned');
  await op('build', { id });
  const revised = await inspect(id, state => state.revisions.length === 2);

  const result = await op('list', {});
  const [item] = result.lessons;
  assert.equal(item.id, id);
  assert.equal(item.title, 'How plants build mass');
  assert.equal(item.minutes, 5);
  assert.equal(item.revisionCount, 2);
  assert.equal(item.sourceCount, 1);
  assert.equal(item.hasDraft, true);
  assert.equal(item.creatorPath, '/?lesson=' + id);
  assert.equal(item.previewPath, '/preview/' + id + '/' + revised.revisions[1].id);
  assert.equal(item.publishedUrl, 'https://lessons.lesson-studio.example' + live.publishedPath);
  assert.ok(Date.parse(item.updatedAt) >= Date.parse(item.createdAt));
  assert.doesNotMatch(JSON.stringify(result), /Unpublished source content|private\.md|easier worked example/);

  const reply = await body('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: { name: 'lesson_list', arguments: {} } });
  assert.deepEqual(reply.result.structuredContent, result);
});

test('legacy and new lesson summaries survive reopening SQLite', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'lesson-library-db-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const filename = join(dir, 'studio.sqlite');
  const agent = createAgent({ project: '' });
  const first = createStudio(filename, agent);
  const created = first.create({ minutes: 40 });
  first.close();
  const db = new DatabaseSync(filename);
  const state = { id: 'legacy', slug: 'legacy', status: 'ready', brief: { minutes: 5 },
    sources: [], messages: [], published: 'revision', revisions: [
      { id: 'revision', document: { title: 'Existing lesson' }, publishedAt: '2026-01-01T00:00:00.000Z' },
    ] };
  db.prepare('INSERT INTO lessons (id, slug, state) VALUES (?, ?, ?)').run(state.id, state.slug, JSON.stringify(state));
  db.close();
  const second = createStudio(filename, agent);
  t.after(() => second.close());
  const [recent, legacy] = second.list().lessons;
  assert.equal(recent.id, created.id);
  assert.equal(recent.updatedAt, created.updatedAt);
  assert.equal(legacy.title, 'Existing lesson');
  assert.equal(legacy.createdAt, null);
  assert.equal(legacy.updatedAt, state.revisions[0].publishedAt);
});

test('trash revokes sharing, can restore a draft, and gates permanent deletion', async t => {
  const { request, op, inspect } = await fixture(t);
  const { id } = await op('create', {});
  await op('source', { id, name: 'private.md', text: 'Sample source material.' });
  await op('message', { id, text: 'How do plants build mass?' });
  await inspect(id, state => state.status === 'planned');
  await op('build', { id });
  const lesson = await inspect(id, state => state.status === 'ready');
  const live = lesson.publishedPath;
  const revision = lesson.published;
  const preview = '/preview/' + id + '/' + revision;
  const headers = { Authorization: 'Bearer test-key' };

  await op('deleteFromTrash', { id, confirm: id }, 409);
  await op('unpublish', { id });
  assert.equal((await request(live)).status, 404);
  assert.equal((await op('publish', { id, revision })).publishedPath, live);
  const moved = await op('trash', { id });
  assert.ok(moved.trashedAt);
  assert.deepEqual(await op('list', {}), { lessons: [] });
  const [trashed] = (await op('list', { trash: true })).lessons;
  assert.equal(trashed.id, id);
  assert.equal(trashed.creatorPath, null);
  assert.equal((await request(live)).status, 404);
  assert.equal((await request(preview, { headers })).status, 404);
  assert.equal((await request(preview + '/media/video', { headers })).status, 404);
  assert.equal((await request('/sources/' + id + '/0', { headers })).status, 404);
  await op('publish', { id, revision }, 404);

  await op('restoreFromTrash', { id });
  const restored = await op('inspect', { id });
  assert.equal(restored.publishedPath, null);
  assert.deepEqual(restored.sources, lesson.sources);
  assert.equal((await request(preview + '/media/video', { headers })).status, 200);
  assert.equal((await op('publish', { id, revision })).publishedPath, live);
  await op('trash', { id });
  await op('deleteFromTrash', { id, confirm: 'wrong' }, 400);
  assert.equal((await op('list', { trash: true })).lessons.length, 1);
  await op('deleteFromTrash', { id, confirm: id });
  assert.deepEqual(await op('list', { trash: true }), { lessons: [] });
  await op('restoreFromTrash', { id }, 404);
  assert.equal((await request(live)).status, 404);
});
