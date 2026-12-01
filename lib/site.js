import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { open, readdir, realpath } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';
import { InputError } from './lesson.js';

const exec = promisify(execFile);
const names = { video: 'video.mp4', audio: 'audio.mp3' };
const logo = './lesson-studio.png';
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

async function file(root, name, limit) {
  try {
    const path = await realpath(join(root, name));
    if (relative(root, path) !== name) throw new InputError('The lesson outputs must be regular files inside the task worktree.', 502);
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > limit) throw new InputError(`The lesson file ${name} is invalid or too large.`, 502);
      return await handle.readFile();
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

export function checkPrivateText(html, sources) {
  if (sources.some(({ text }) => {
    const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return [text, escaped, JSON.stringify(text).slice(1, -1)].some(value => value && html.includes(value));
  })) throw new InputError('The generated page includes a complete private upload. Ask for a revision that paraphrases it.', 409);
}

export async function readSite(worktree, sources, inheritedPage, readPriorMedia = () => undefined) {
  const root = await realpath(worktree);
  const question = (await file(root, 'question.txt', 700))?.toString('utf8').trim();
  if (question) return { question };
  const page = await file(root, 'site/index.html', 2_000_000);
  if (!page) throw new InputError('The T3 task finished without site/index.html. Retry this request.', 502);
  let html = page.toString('utf8');
  const title = html.match(/<title(?:\s[^>]*)?>([^<]{1,200})<\/title\s*>/i)?.[1].trim();
  if (!/^\s*<!doctype html>/i.test(html) || !title || !/<\/html\s*>\s*$/i.test(html)) {
    throw new InputError('The T3 task must write a complete HTML page with a title.', 502);
  }
  checkPrivateText(html, sources);
  if (html.includes(logo)) {
    const mark = await file(root, 'site/lesson-studio.png', 65_536);
    if (!mark || !mark.subarray(0, pngSignature.length).equals(pngSignature)) {
      throw new InputError('The lesson references a missing or invalid Lesson Studio logo.', 502);
    }
    html = html.replaceAll(logo, 'data:image/png;base64,' + mark.toString('base64'));
  }
  const media = {};
  let hasNewMedia = false;
  for (const [kind, name] of Object.entries(names)) {
    const path = `site/${name}`;
    const asset = await file(root, path, 32_000_000);
    if (!asset) {
      const link = './' + name;
      if (!html.includes(link)) continue;
      const prior = inheritedPage?.includes(link) && readPriorMedia(kind);
      if (!prior) throw new InputError(`The generated page references missing ${name}.`, 502);
      media[kind] = prior;
      continue;
    }
    try {
      const { stdout } = await exec('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file',
        '-f', kind === 'video' ? 'mov' : 'mp3', '-show_entries', 'stream=codec_type',
        '-of', 'csv=p=0', join(root, path)], { timeout: 6000, maxBuffer: 8000 });
      if (!stdout.trim().split(/\r?\n/).includes(kind)) throw new Error('Missing media stream');
    } catch { throw new InputError(`The generated ${name} is unreadable.`, 502); }
    media[kind] = asset;
    hasNewMedia = true;
  }

  if (html === inheritedPage && !hasNewMedia) {
    throw new InputError('The T3 task left the prior site unchanged. Retry or clarify the requested edit.', 502);
  }

  const scenes = [];
  const directory = await realpath(join(root, 'scenes')).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (directory === join(root, 'scenes')) {
    const files = await readdir(directory);
    for (const name of files.filter(name => /^[\w-]{1,80}\.py$/.test(name)).sort().slice(0, 10)) {
      const code = await file(root, 'scenes/' + name, 150_000);
      if (code) scenes.push({ name, code });
    }
  }
  return { site: { title, html, media, scenes } };
}

export function renderSite(html, assetBase) {
  return Object.entries(names).reduce((page, [kind, name]) =>
    page.replaceAll('./' + name, assetBase + '/' + kind), html);
}
