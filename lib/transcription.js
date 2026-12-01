import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { InputError } from './lesson.js';
import { t3Environment } from './projects.js';

const exec = promisify(execFile);
const options = Buffer.from(JSON.stringify({
  speechLanguage: 'auto',
  speechTranslateToEnglish: false,
  speechCustomWords: [],
  speechRemoveFillerWords: true,
  speechSilenceFiltering: true,
}));
const format = 'application/octet-stream';

async function decodeRecording(audio) {
  try {
    const convert = exec('ffmpeg', ['-v', 'error', '-nostdin', '-protocol_whitelist', 'pipe',
      '-format_whitelist', 'matroska,webm,ogg,mov,mp4,m4a,3gp,3g2,mj2,wav', '-i', 'pipe:0',
      '-vn', '-t', '60', '-ac', '1', '-ar', '16000', '-f', 'f32le', 'pipe:1'],
    { encoding: 'buffer', timeout: 15_000, maxBuffer: 4_000_000, env: t3Environment() });
    convert.child.stdin.on('error', () => {});
    convert.child.stdin.end(audio);
    const { stdout } = await convert;
    if (stdout.length && stdout.length % 4 === 0) return stdout;
  } catch {
    throw new InputError('The microphone recording could not be read.');
  }
  throw new InputError('The microphone recording is empty.');
}

async function localOrigin(home) {
  try {
    const state = JSON.parse(await readFile(join(home, 'userdata', 'server-runtime.json'), 'utf8'));
    if (typeof state.origin !== 'string') throw new Error('Missing T3 origin.');
    const url = new URL(state.origin);
    if (['http:', 'https:'].includes(url.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
        !url.username && !url.password) return url.origin;
  } catch {
    throw new InputError('The local T3 Code transcription service is unavailable.', 503);
  }
  throw new InputError('The local T3 Code transcription service is unavailable.', 503);
}

export function createTranscription({
  enabled = process.env.T3_SPEECH_ENABLED === '1' ||
    (process.env.T3_SPEECH_ENABLED !== '0' && Boolean(process.env.T3_PROJECT)),
  binary = process.env.T3_BIN || 't3',
  home = process.env.T3CODE_HOME || join(homedir(), '.t3'),
} = {}) {
  const auth = (...args) => exec(binary, ['auth', 'session', ...args, '--base-dir', home],
    { timeout: 15_000, maxBuffer: 64_000, env: t3Environment() });

  return {
    enabled,
    async transcribe(audio) {
      if (!enabled) throw new InputError('T3 Code transcription is unavailable.', 503);
      const origin = await localOrigin(home);
      const pcm = await decodeRecording(audio);
      const size = Buffer.alloc(4);
      size.writeUInt32LE(options.length);
      let id;
      try {
        const { stdout } = await auth('issue', '--scope', 'orchestration:operate', '--ttl', '5m',
          '--label', 'Lesson Studio transcription', '--json');
        const session = JSON.parse(stdout);
        id = session.sessionId ?? session.session?.sessionId ?? session.session?.id ?? session.id;
        if (typeof session.token !== 'string' || typeof id !== 'string') {
          throw new Error('Invalid T3 authentication response.');
        }
        const response = await fetch(new URL('/api/voice/transcribe', origin), {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + session.token, 'Content-Type': format },
          body: Buffer.concat([size, options, pcm]),
          redirect: 'error',
          signal: AbortSignal.timeout(90_000),
        });
        if (!response.ok) {
          const status = response.status === 503 ? 503 : 502;
          throw new InputError(`T3 Code transcription returned HTTP ${response.status}. Try recording again.`, status);
        }
        const result = await response.json();
        if (typeof result.text !== 'string') throw new Error('Invalid T3 transcription response.');
        return { text: result.text };
      } catch (error) {
        if (error instanceof InputError) throw error;
        throw new InputError('T3 Code could not transcribe this recording. Try again.', 502);
      } finally {
        if (typeof id === 'string') await auth('revoke', id).catch(() => {});
      }
    },
  };
}
