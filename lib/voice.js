import { createHash } from 'node:crypto';
import { InputError, string } from './lesson.js';
import { createTranscription } from './transcription.js';

const sha256 = value => createHash('sha256').update(value).digest('hex');

export function createVoice({ transcription = createTranscription() } = {}) {
  const url = process.env.VOICE_LAB_URL;
  const token = process.env.VOICE_LAB_API_TOKEN;
  const realtimeVoice = process.env.VOICE_LAB_REALTIME_VOICE || 'af_heart';
  const narrationVoice = process.env.VOICE_LAB_NARRATION_VOICE || 'bf_emma';
  const tts = Boolean(url && token);
  let synthesis = Promise.resolve();

  const serial = work => {
    const result = synthesis.then(work);
    synthesis = result.catch(() => {});
    return result;
  };

  async function request(path, options = {}) {
    if (!tts) throw new InputError('Voice Lab playback is unavailable.', 503);
    const response = await fetch(new URL(path, url), {
      ...options, headers: { ...options.headers, Authorization: `Bearer ${token}` },
      redirect: 'error', signal: AbortSignal.timeout(35_000),
    });
    if (!response.ok) throw new InputError(`Voice Lab playback returned HTTP ${response.status}.`, 502);
    return response;
  }

  async function wave(response) {
    if (!response.headers.get('Content-Type')?.includes('audio/')) {
      throw new InputError('Voice Lab did not return an audio file.', 502);
    }
    const data = Buffer.from(await response.arrayBuffer());
    if (data.toString('ascii', 0, 4) !== 'RIFF' || data.toString('ascii', 8, 12) !== 'WAVE') {
      throw new InputError('Voice Lab returned an invalid WAV file.', 502);
    }
    return data;
  }

  return {
    tts,
    stt: transcription.enabled,
    transcribe: transcription.transcribe,
    speak(value) {
      const text = string(value, 'Speech', 900);
      return serial(async () => wave(await request('/api/tts/synthesize', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ engine: 'kokoro', voice: realtimeVoice, quality: 'realtime', text }),
      })));
    },
    narrate(value) {
      const text = string(value, 'Narration', 3000);
      const body = JSON.stringify({ engine: 'kokoro', voice: narrationVoice, quality: 'narration', text });
      return serial(async () => {
        const submitted = await request('/api/tts/jobs', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `lesson-${sha256(body)}` },
          body,
        });
        let job = await submitted.json();
        const id = job.id;
        if (!/^[\w-]{10,80}$/.test(id ?? '')) throw new InputError('Voice Lab returned an invalid job ID.', 502);
        for (let wait = 0; job.status === 'running' && wait < 6; wait++) {
          job = await (await request(`/api/tts/jobs/${id}?wait_seconds=25`)).json();
        }
        if (job.status !== 'succeeded' || !Number.isFinite(job.duration_seconds) || job.duration_seconds <= 0) {
          throw new InputError('Voice Lab narration did not finish. Retry to resume the speech job.', 502);
        }
        const audio = await wave(await request(`/api/tts/artifacts/${id}.wav`));
        if (audio.length !== job.bytes || sha256(audio) !== job.sha256) {
          throw new InputError('Voice Lab narration failed its file integrity check.', 502);
        }
        return { audio, seconds: job.duration_seconds };
      });
    },
  };
}
