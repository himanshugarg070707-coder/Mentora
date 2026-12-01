import { execFile } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { InputError } from './lesson.js';

const exec = promisify(execFile);
const templatePath = fileURLToPath(new URL('../templates/lesson/', import.meta.url));
const templateFiles = ['.gitignore', 'AGENTS.md', 'README.md', 'scenes/.gitkeep',
  'site/lesson-studio.png', 'sources/.gitkeep', 'package.json', 'package-lock.json',
  'tools/add.mjs', 'tools/mermaid.mjs', 'tools/render.mjs', 'tools/plot.mjs'];

export function t3Environment() {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    ['HOME', 'PATH', 'LANG', 'SHELL', 'USER', 'LOGNAME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME',
      'XDG_RUNTIME_DIR', 'T3CODE_HOME'].includes(key)));
}

export function createProjects({ project, baseRef, directory, binary = 't3' }) {
  return {
    async forLesson(lesson) {
      if (lesson.project) return lesson.project;
      if (!directory) {
        return { parentProject: project, address: project, baseRef, dedicated: false };
      }
      if (!/^[a-f\d-]{36}$/.test(lesson.id)) throw new InputError('Invalid lesson project identifier.');
      const workspace = resolve(directory, lesson.id);
      await mkdir(workspace, { recursive: true, mode: 0o700 });
      const git = (...args) => exec('git', ['-c', 'core.hooksPath=/dev/null', '-C', workspace, ...args],
        { env: t3Environment(), timeout: 10_000 });
      await git('init', '--initial-branch=main', '--quiet');
      try {
        await git('rev-parse', '--verify', 'HEAD');
      } catch {
        try {
          for (const file of templateFiles) {
            const target = join(workspace, file);
            await mkdir(dirname(target), { recursive: true });
            await copyFile(join(templatePath, file), target);
          }
        } catch (error) {
          if (error.code === 'ENOENT') {
            throw new InputError('The lesson template is missing. Initialize templates/lesson before creating a workspace.', 503);
          }
          throw error;
        }
        const readme = join(workspace, 'README.md');
        const starter = (await readFile(readme, 'utf8')).replace(/^# Lesson Studio template/, '# Lesson Studio lesson');
        await writeFile(readme, `${starter.trimEnd()}\n\n## Workspace\n\nLesson ID: \`${lesson.id}\`\nParent T3 project: \`${project}\`\n`);
        await git('add', '--', ...templateFiles);
        await git('-c', 'user.name=Lesson Studio', '-c', 'user.email=lesson-studio@localhost',
          '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'Initialize lesson from Studio template');
      }
      const t3 = (...args) => exec(binary, args, { env: t3Environment(), timeout: 30_000 });
      try {
        await t3('project', 'add', workspace, '--title', `Lesson Studio · ${lesson.id.slice(0, 8)}`);
      } catch {
        try { await t3('thread', 'list', '--project', workspace, '--json'); }
        catch { throw new InputError('T3 Code could not register this lesson workspace. Check the host connection and retry.', 502); }
      }
      return { parentProject: project, address: workspace, baseRef: 'main', dedicated: true };
    },
  };
}
