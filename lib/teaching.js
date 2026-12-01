import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const taskPrompt = readFileSync(new URL('../prompts/lesson-task.md', import.meta.url), 'utf8').trim();
const followupPrompt = readFileSync(new URL('../prompts/lesson-followup.md', import.meta.url), 'utf8').trim();
const designGuide = fileURLToPath(new URL('../prompts/lesson-design.md', import.meta.url));

export async function writeTeachingInputs(root, lesson) {
  const last = lesson.revisions.at(-1);
  if (!lesson.sources.length && !last) return {};
  const directory = resolve(root, lesson.id);
  await mkdir(directory, { recursive: true, mode: 0o700 });

  async function snapshot(content, extension) {
    const name = createHash('sha256').update(content).digest('hex');
    const path = join(directory, name + extension);
    try { await writeFile(path, content, { mode: 0o600, flag: 'wx' }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    return path;
  }

  return {
    sources: await Promise.all(lesson.sources.map(async ({ name, text }) => ({
      name, path: await snapshot(text, '.txt'),
    }))),
    priorRevision: last?.site ? await snapshot(last.site, '.html')
      : last ? await snapshot(JSON.stringify(last.document), '.json') : undefined,
  };
}

export function createTeaching({ directory = process.env.TEACHING_SKILLS_DIR || join(homedir(), '.agents', 'skills') } = {}) {
  function reference(name) {
    try { return name + ' ' + realpathSync(join(directory, name, 'SKILL.md')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return '';
    }
  }

  function render(prompt, values) {
    return prompt.replace(/\{\{([\w:-]+)\}\}/g, (_, key) => {
      if (key.startsWith('skill:')) return reference(key.slice('skill:'.length));
      if (Object.hasOwn(values, key)) return values[key];
      throw new Error(`Unknown prompt placeholder: ${key}`);
    }).trim();
  }

  function task(lesson, project, inputs, manim) {
    const history = lesson.messages.slice(-6).filter(item => item.text !== lesson.brief.request)
      .map(({ role, text }) => [role, text]);
    const authoring = {
      render: fileURLToPath(new URL('../dist/lesson-tools/render.mjs', import.meta.url)),
      plot: fileURLToPath(new URL('../dist/lesson-tools/plot.js', import.meta.url)),
      plotLicense: fileURLToPath(new URL('../dist/lesson-tools/plot-license.md', import.meta.url)),
    };
    const context = { lesson: lesson.id, parentProject: project.parentProject,
      minutes: lesson.brief.minutes, history, ...inputs, authoring, manim };
    if (lesson.brief.goal) context.approvedGoal = lesson.brief.goal;
    return render(taskPrompt, { request: lesson.brief.request || '', designGuide, input: JSON.stringify(context) });
  }

  return { task, followup: (request, inputs) => render(followupPrompt, { request, input: JSON.stringify(inputs) }) };
}
