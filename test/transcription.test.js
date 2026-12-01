import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTranscription } from '../lib/transcription.js';

function recording() {
  const samples = 1600;
  const wave = Buffer.alloc(44 + samples * 2);
  wave.write('RIFF', 0);
  wave.writeUInt32LE(wave.length - 8, 4);
  wave.write('WAVEfmt ', 8);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20);
  wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(16000, 24);
  wave.writeUInt32LE(32000, 28);
  wave.writeUInt16LE(2, 32);
  wave.writeUInt16LE(16, 34);
  wave.write('data', 36);
  wave.writeUInt32LE(samples * 2, 40);
  for (let sample = 0; sample < samples; sample++) wave.writeInt16LE(8192, 44 + sample * 2);
  return wave;
}

test('transcription sends T3 PCM framing and revokes the session on success and failure', async t => {
  const root = await mkdtemp(join(tmpdir(), 'lesson-transcription-'));
  const log = join(root, 'calls');
  const binary = join(root, 't3-fixture');
  await writeFile(binary, `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n');
if (args[2] === 'issue') console.log(JSON.stringify({ token: 'fixture-token', sessionId: 'fixture-session' }));
`, { mode: 0o700 });
  const requests = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    requests.push({ path: request.url, auth: request.headers.authorization,
      type: request.headers['content-type'], body: Buffer.concat(chunks) });
    const first = requests.length === 1;
    response.writeHead(first ? 200 : 503, { 'Content-Type': 'application/json' })
      .end(JSON.stringify(first ? { text: 'Carbon enters the leaf.' } : { detail: 'busy' }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  await mkdir(join(root, 'userdata'));
  const runtime = join(root, 'userdata', 'server-runtime.json');
  await writeFile(runtime, JSON.stringify({ origin: 'http://127.0.0.1:' + server.address().port }));
  const adapter = createTranscription({ enabled: true, binary, home: root });
  assert.deepEqual(await adapter.transcribe(recording()), { text: 'Carbon enters the leaf.' });
  await assert.rejects(adapter.transcribe(recording()), { status: 503, message: /T3 Code transcription/ });

  const [first] = requests;
  assert.equal(first.path, '/api/voice/transcribe');
  assert.equal(first.auth, 'Bearer fixture-token');
  assert.equal(first.type, 'application/octet-stream');
  const offset = 4 + first.body.readUInt32LE();
  assert.deepEqual(JSON.parse(first.body.subarray(4, offset).toString()), {
    speechLanguage: 'auto',
    speechTranslateToEnglish: false,
    speechCustomWords: [],
    speechRemoveFillerWords: true,
    speechSilenceFiltering: true,
  });
  assert.equal(first.body.length - offset, 1600 * 4);
  assert.equal(first.body.readFloatLE(offset), .25);

  await writeFile(runtime, JSON.stringify({ origin: 'https://example.com' }));
  await assert.rejects(adapter.transcribe(recording()), { status: 503, message: /local T3 Code/ });
  const calls = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(calls.map(args => args.slice(2, 4)), [
    ['issue', '--scope'], ['revoke', 'fixture-session'],
    ['issue', '--scope'], ['revoke', 'fixture-session'],
  ]);
  assert.equal(calls[0][4], 'orchestration:operate');
});
