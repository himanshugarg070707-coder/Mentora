import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { createPilotAgent } from '../lib/pilot-agent.js';

test('pilot sends one request to the selected model and checks the returned website', async t => {
  const requests = [];
  const proxy = createServer(async (request, response) => {
    const payload = JSON.parse(await new Response(request).text());
    requests.push({ url: request.url, ...payload });
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({
      model: payload.input.includes('Return an incorrect model') ? 'gpt-6.2-sol' : payload.model,
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text',
        text: '<!doctype html><html><head><title>Example</title></head><body><main>Lesson</main></body></html>' }] }],
    }));
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  t.after(() => proxy.close());
  const agent = createPilotAgent({ proxy: 'http://127.0.0.1:' + proxy.address().port, token: 'fixture-key' });
  const context = { onProgress() {} };
  const lesson = { brief: { minutes: 15, model: 'gpt-6-luna', request: 'Teach a sample topic' }, revisions: [] };
  const run = () => agent.respond('task', lesson, undefined, undefined, undefined, context);
  assert.equal((await run()).site.title, 'Example');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/v1/responses');
  assert.equal(requests[0].model, 'gpt-6-luna');
  assert.equal(requests[0].store, false);
  assert.equal(requests[0].tools, undefined);
  assert.equal(JSON.parse(requests[0].input).learningTimeMinutes, 15);
  lesson.brief.model = 'gpt-6.2-sol';
  await assert.rejects(run(), /Choose an available lesson build model/);
  assert.equal(requests.length, 1);
  lesson.brief.model = 'gpt-6.1-terra';
  lesson.brief.request = 'Return an incorrect model';
  await assert.rejects(run(), /The selected model did not finish/);
});
