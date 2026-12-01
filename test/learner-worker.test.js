import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../deploy/learner-worker.js';

test('the learner Worker forwards public lesson reads and video ranges only', async t => {
  const base = 'https://lessons.lesson-studio.raghav56.tech';
  const slug = 'd1'.repeat(16);
  const lesson = '/l/' + slug;
  const asset = lesson + '/media/8b284060-12cd-44bb-968b-2421758f5c51/video';
  const upstream = new Response(new Uint8Array([8, 9]), { status: 206 });
  const transport = t.mock.method(globalThis, 'fetch', async () => upstream);
  const env = { LEARNER_ORIGIN_KEY: 'worker-key' };

  for (const [method, path] of [['GET', '/api/config'], ['GET', lesson + '/x'], ['POST', lesson]]) {
    assert.equal((await worker.fetch(new Request(base + path, { method }), env)).status, 404);
  }
  assert.equal((await worker.fetch(new Request(base + lesson), {})).status, 503);
  assert.equal(transport.mock.callCount(), 0);

  const response = await worker.fetch(new Request(base + asset + '?private=metadata', {
    headers: { Range: 'bytes=2-3', Authorization: 'Bearer private', 'X-Lesson-Origin-Key': 'untrusted' },
  }), env);
  assert.equal(response, upstream);
  const [[url, options]] = transport.mock.calls.map(call => call.arguments);
  assert.equal(url, 'https://lesson-studio-learner-origin.raghav56.tech' + asset);
  assert.equal(options.headers.get('Range'), 'bytes=2-3');
  assert.equal(options.headers.get('X-Lesson-Origin-Key'), 'worker-key');
  assert.equal(options.headers.get('Authorization'), null);
  assert.equal(options.cache, 'no-store');
  assert.equal(options.redirect, 'manual');

  transport.mock.mockImplementationOnce(async () => Response.redirect('https://example.com/'));
  const redirect = await worker.fetch(new Request(base + lesson), env);
  assert.equal(redirect.status, 502);
  assert.equal(redirect.headers.get('Location'), null);
});
