import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InputError } from './lesson.js';
import { pilotModels } from './pilot-quota.js';
import { readSite } from './site.js';

const instructions = readFileSync(new URL('../prompts/pilot-lesson.md', import.meta.url), 'utf8');
const [terra] = pilotModels;

export function createPilotAgent({
  proxy = process.env.STUDIO_PILOT_PROXY,
  token = process.env.STUDIO_PILOT_PROXY_TOKEN,
} = {}) {
  const origin = proxy && new URL(proxy);
  if (!origin || origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1' ||
    origin.username || origin.password || !token) {
    throw new Error('Configure the teammate pilot with a loopback model proxy and token.');
  }
  const endpoint = new URL('/v1/responses', origin);
  return {
    mode: 'pilot',
    model: terra,
    models: pilotModels,
    fileTasks: true,
    github: false,
    async respond(_phase, lesson, _thread, _project, _repository, { onProgress }) {
      const model = lesson.brief.model ?? terra;
      if (!pilotModels.includes(model)) throw new InputError('Choose an available lesson build model.');
      const prior = lesson.revisions.at(-1);
      const input = JSON.stringify({
        learningTimeMinutes: lesson.brief.minutes,
        request: lesson.brief.request,
        priorLesson: prior?.site?.length <= 80_000 ? prior.site : prior?.document,
      });
      onProgress('drafting');
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model, instructions, input, stream: false, store: false, max_output_tokens: 8500,
          reasoning: { effort: model === terra ? 'medium' : 'low' },
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(180_000),
      }).catch(() => {
        throw new InputError('The model connection did not complete. You can retry while requests remain.', 502);
      });
      if (!response.ok) {
        throw new InputError('The model did not accept this build. You can retry while requests remain.', 502);
      }
      const result = await response.json().catch(() => null);
      if (result?.model !== model || result?.status !== 'completed') {
        throw new InputError('The selected model did not finish the lesson draft.', 502);
      }
      const html = result.output?.filter(item => item.type === 'message')
        .flatMap(item => item.content ?? []).filter(item => item.type === 'output_text')
        .map(item => item.text).join('').trim().replace(/^```(?:html)?\s*|\s*```$/gi, '');
      if (!html) throw new InputError('The selected model returned no lesson page.', 502);
      onProgress('checking');
      const folder = await mkdtemp(join(tmpdir(), 'lesson-pilot-'));
      try {
        await mkdir(join(folder, 'site'));
        await writeFile(join(folder, 'site/index.html'), html);
        const checked = await readSite(folder, [], prior?.site);
        onProgress('saving');
        return checked;
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
  };
}
