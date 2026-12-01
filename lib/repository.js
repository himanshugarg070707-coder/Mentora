import { execFile } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { InputError } from './lesson.js';

const exec = promisify(execFile);

export function createRepository({ org = process.env.STUDIO_GITHUB_ORG, command = exec } = {}) {
  if (!org) return null;
  if (!/^[a-z\d][a-z\d-]{0,38}$/i.test(org)) throw new Error('Invalid GitHub organization.');
  const env = { ...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' };
  for (const key of Object.keys(env)) {
    if (/^(?:STUDIO_|VOICE_LAB_)/.test(key)) delete env[key];
  }
  const gh = (...args) => command('gh', args, { env, timeout: 20_000 });

  async function repoFor(lesson) {
    const name = 'lesson-' + lesson.id;
    const fullName = `${org}/${name}`;
    const read = async () => JSON.parse((await gh('api', `repos/${fullName}`)).stdout);
    async function create() {
      try {
        const { stdout } = await gh('api', '--method', 'POST', `orgs/${org}/repos`,
          '-f', `name=${name}`, '-F', 'private=true');
        return JSON.parse(stdout);
      } catch {
        return read();
      }
    }
    let repo;
    try { repo = await read().catch(create); }
    catch { throw new InputError(`Couldn't create or access the private repository in ${org}.`, 502); }
    if (!repo.private || repo.full_name?.toLowerCase() !== fullName.toLowerCase()) {
      throw new InputError('The GitHub repository did not pass the ownership and privacy check.', 409);
    }
    return `https://github.com/${fullName}`;
  }

  async function sync(lesson, project, artifact) {
    if (!project?.dedicated) throw new InputError('The lesson needs its own workspace before GitHub sync.', 409);
    const url = await repoFor(lesson);
    const root = project.address;
    const git = (...args) => command('git', [
      '-C', root, '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false',
      '-c', 'user.name=Lesson Studio', '-c', 'user.email=lesson-studio@localhost',
      ...args,
    ], { env, timeout: 35_000 });

    try {
      const { stdout } = await git('remote');
      if (stdout.split(/\s+/).includes('origin')) {
        const current = (await git('remote', 'get-url', 'origin')).stdout.trim();
        if (![url, url + '.git'].some(value => value.toLowerCase() === current.toLowerCase())) {
          throw new Error('Unrecognized repository remote');
        }
      } else {
        await git('remote', 'add', 'origin', url + '.git');
      }
      const sources = join(root, 'sources');
      await rm(sources, { recursive: true, force: true });
      await mkdir(sources, { mode: 0o700 });
      for (const [index, source] of lesson.sources.entries()) {
        const name = source.name.replace(/[^\p{L}\p{N}_.-]/gu, '_').slice(0, 120);
        await writeFile(join(sources, `${index + 1}-${name || 'source.txt'}`), source.text, { mode: 0o600 });
      }

      if (!lesson.sources.length) await writeFile(join(sources, '.gitkeep'), '');
      const paths = ['sources'];
      if (artifact) {
        const site = join(root, 'site');
        await mkdir(site, { recursive: true });
        await writeFile(join(site, 'index.html'), artifact.html);
        paths.push('site/index.html');
        if (artifact.scenes?.length) {
          const scenes = join(root, 'scenes');
          await mkdir(scenes, { recursive: true });
          for (const { name, code } of artifact.scenes) {
            await writeFile(join(scenes, name), code);
            paths.push(`scenes/${name}`);
          }
        }
      }
      await git('add', '--', ...paths);
      const { stdout: staged } = await git('diff', '--cached', '--name-only');
      if (staged.trim()) await git('commit', '--quiet', '-m', artifact ? 'Save lesson revision' : 'Save private sources');
      await git('-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential',
        'push', '--quiet', url + '.git', 'HEAD:refs/heads/main');
      return { url, status: 'synced' };
    } catch {
      throw new InputError('GitHub sync failed. Your lesson and sources are still saved in Lesson Studio.', 502);
    }
  }

  return { sync };
}
