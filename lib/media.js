import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { InputError } from './lesson.js';

const exec = promisify(execFile);
const scene = fileURLToPath(new URL('../scenes/trace.py', import.meta.url));

function wrap(text) {
  const lines = [''];
  for (const word of text.split(/\s+/)) {
    const tail = lines.at(-1);
    if (tail.length + word.length + 1 > 57 && tail) lines.push(word);
    else lines[lines.length - 1] = [tail, word].filter(Boolean).join(' ');
  }
  return lines;
}

export function createMediaRenderer(voice, python = process.env.MANIM_PYTHON) {
  return {
    supports: kind => kind === 'video' ? Boolean(python) : voice.tts,
    async render(kind, document) {
      const item = document.media.find(item => item.kind === kind);
      const dir = await mkdtemp(join(tmpdir(), 'lesson-media-'));
      try {
        if (kind === 'audio') {
          if (!item.transcript) throw new InputError('Add a transcript to prepare audio.');
          const raw = join(dir, 'narration.wav');
          const output = join(dir, 'narration.mp3');
          await writeFile(raw, (await voice.narrate(item.transcript)).audio);
          await exec('ffmpeg', ['-v', 'error', '-i', raw, '-codec:a', 'libmp3lame', output], { timeout: 60_000 });
          return await readFile(output);
        }
        const trace = document.sections.find(section => section.type === 'trace');
        if (!trace) throw new InputError('Add an interactive trace to prepare a video.');
        const details = { heading: trace.heading, steps: trace.steps.map(step => ({
          label: step.label, lines: wrap(step.detail),
        })) };
        if (item.beats?.length && !voice.tts) {
          throw new InputError('Enable Voice Lab narration to render this video.');
        }
        for (const beat of item.beats ?? []) {
          const file = join(dir, `beat-${beat.step}.wav`);
          const { audio, seconds } = await voice.narrate(beat.text);
          await writeFile(file, audio);
          details.steps[beat.step].narration = { file, seconds };
        }
        const config = join(dir, 'trace.json');
        await writeFile(config, JSON.stringify(details));
        const env = { PATH: process.env.PATH, HOME: process.env.HOME, LANG: process.env.LANG,
          LESSON_TRACE: config, PYTHONDONTWRITEBYTECODE: '1' };
        await exec(python, ['-m', 'manim', '-qm', '--renderer', 'cairo', '--disable_caching', '--media_dir',
          dir, scene, 'LessonTrace'], { cwd: dir, env, timeout: 240_000, maxBuffer: 2_000_000 });
        const output = join(dir, 'lesson.mp4');
        await exec('ffmpeg', ['-v', 'error', '-i', join(dir, 'videos', 'trace', '720p30', 'LessonTrace.mp4'),
          '-c', 'copy', '-movflags', '+faststart', output], { timeout: 30_000 });
        return await readFile(output);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}
