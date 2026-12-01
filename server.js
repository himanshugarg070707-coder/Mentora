import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { createAgent } from './lib/agent.js';
import { InputError, mediaTypes } from './lib/lesson.js';
import { createMediaRenderer } from './lib/media.js';
import { mcpHandler } from './lib/mcp.js';
import { createPilotAgent } from './lib/pilot-agent.js';
import { pilotActivity, pilotModels, refillPilotQuota } from './lib/pilot-quota.js';
import { createStudio, fileFor } from './lib/studio.js';
import { openStudioDatabase } from './lib/studio-db.js';
import { createVoice } from './lib/voice.js';
import { diagramImage, renderDiagramBlocks } from './dist/lesson-tools/diagrams.mjs';
import { createAccounts } from './dist/lesson-tools/accounts.mjs';

const exec = promisify(execFile);
const ops = new Set(['create', 'list', 'inspect', 'source', 'message', 'followup', 'retry', 'build', 'preview', 'publish',
  'unpublish', 'restore', 'renderMedia', 'syncRepository', 'trash', 'restoreFromTrash', 'deleteFromTrash']);
const pilotOps = new Set(['create', 'list', 'inspect', 'message', 'retry', 'build', 'preview']);
const pilotOwnerOps = new Set(['inspect', 'preview', 'trash', 'restoreFromTrash', 'deleteFromTrash']);
const accountOps = new Set(['accounts', 'inviteAccount', 'cancelInvitation', 'setAccountAccess', 'refillTeamQuota']);
const unavailableInPilot = () => new InputError('This action is unavailable in the teammate pilot.', 403);
const demoAssets = Object.fromEntries(Object.entries(fileFor).map(([kind, file]) =>
  [kind, readFileSync(new URL(`./demo/${file}`, import.meta.url))]));
const demoFiles = new Map([
  ['/demos', ['demo/collection.html', 'text/html; charset=utf-8']],
  ['/demo/collection.css', ['demo/collection.css', 'text/css; charset=utf-8']],
  ['/demo/shared.css', ['demo/shared.css', 'text/css; charset=utf-8']],
  ['/demo', ['demo/index.html', 'text/html; charset=utf-8']],
  ['/demo/calculator', ['demo/calculator/index.html', 'text/html; charset=utf-8']],
  ['/demo/calculator/style.css', ['demo/calculator/style.css', 'text/css; charset=utf-8']],
  ['/demo/calculator/workbench.js', ['demo/calculator/workbench.js', 'text/javascript; charset=utf-8']],
  ['/demo/calculator/engine.js', ['demo/calculator/engine.js', 'text/javascript; charset=utf-8']],
  ['/demo/archive', ['demo/archive/index.html', 'text/html; charset=utf-8']],
  ['/demo/archive/style.css', ['demo/archive/style.css', 'text/css; charset=utf-8']],
  ['/demo/archive/lesson.js', ['demo/archive/lesson.js', 'text/javascript; charset=utf-8']],
  ['/demo/archive/file-print.webp', ['demo/archive/file-print.webp', 'image/webp']],
  ['/demo/archive/negative.webp', ['demo/archive/negative.webp', 'image/webp']],
  ['/demo/archive/file-detail.webp', ['demo/archive/file-detail.webp', 'image/webp']],
  ['/demo/archive/negative-detail.webp', ['demo/archive/negative-detail.webp', 'image/webp']],
  ['/demo/lesson.css', ['demo/lesson.css', 'text/css; charset=utf-8']],
  ['/demo/lesson.js', ['demo/lesson.js', 'text/javascript; charset=utf-8']],
  ['/demo/leaves.webp', ['demo/leaves.webp', 'image/webp']],
  ['/demo/film-poster.webp', ['demo/film-poster.webp', 'image/webp']],
  ['/demo/carbon.vtt', ['demo/carbon.vtt', 'text/vtt; charset=utf-8']],
  ['/demo/carbon-chapters.vtt', ['demo/carbon-chapters.vtt', 'text/vtt; charset=utf-8']],
  ['/demo/fonts/fraunces.woff2', ['demo/fonts/fraunces.woff2', 'font/woff2']],
  ['/demo/fonts/manrope.woff2', ['demo/fonts/manrope.woff2', 'font/woff2']],
  ['/demo/mark.png', ['web/favicon.png', 'image/png']],
]);
const staticFiles = new Map([['/', ['dist/creator/index.html', 'text/html']], ['/studio.css', ['web/studio.css', 'text/css']],
  ['/library', ['web/admin.html', 'text/html']],
  ['/admin', ['web/admin.html', 'text/html']], ['/admin.css', ['web/admin.css', 'text/css']],
  ['/admin.js', ['web/admin.js', 'text/javascript']], ['/lesson-studio.png', ['web/favicon.png', 'image/png']]]);
const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'Content-Security-Policy': "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

function send(res, status, type, body, extra = {}) {
  res.writeHead(status, { ...headers, 'Content-Type': type, ...extra }).end(body);
}
const json = (res, status, data) => send(res, status, 'application/json', JSON.stringify(data));
function serveLesson(res, page, requestOrigin) {
  const html = renderDiagramBlocks(page.html);
  if (!page.mediaPath) return send(res, 200, 'text/html; charset=utf-8', html, {
    'Content-Security-Policy': headers['Content-Security-Policy'] + '; img-src data:',
  });
  const media = new URL(page.mediaPath, requestOrigin).href;
  return send(res, 200, 'text/html; charset=utf-8', html, {
    'Content-Security-Policy': `sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src ${media}; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
}

function sendAsset(req, res, bytes, type) {
  const data = Buffer.from(bytes);
  const match = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return send(res, 200, type, data, { 'Accept-Ranges': 'bytes' });
  const start = match[1] ? Number(match[1]) : Math.max(0, data.length - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), data.length - 1) : data.length - 1;
  if (start > end) return send(res, 416, type, '', { 'Content-Range': `bytes */${data.length}` });
  send(res, 206, type, data.subarray(start, end + 1), {
    'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${data.length}`,
  });
}

async function bytes(req, max) {
  if (Number(req.headers['content-length']) > max) {
    req.resume();
    throw new InputError('Request is too large.', 413);
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total <= max) chunks.push(chunk);
  }
  if (total > max) throw new InputError('Request is too large.', 413);
  return Buffer.concat(chunks);
}

async function jsonBody(req) {
  if (req.headers['content-type']?.split(';')[0]?.trim() !== 'application/json') {
    throw new InputError('Send application/json.', 415);
  }
  let body;
  try { body = JSON.parse(await bytes(req, 400_000)); }
  catch (error) {
    if (error instanceof InputError) throw error;
    throw new InputError('Invalid JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new InputError('Expected a JSON object.');
  return body;
}

function same(a, b) {
  const left = Buffer.from(a || '');
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function createApp({ filename, pilot = process.env.STUDIO_TEAM_PILOT === '1',
  voice = pilot ? { tts: false, stt: false } : createVoice(),
  agent = pilot ? createPilotAgent() : createAgent(),
  renderer = pilot ? null : createMediaRenderer(voice), secret = process.env.STUDIO_KEY,
  creatorOrigin = process.env.STUDIO_ORIGIN, learnerOrigin = process.env.STUDIO_LEARNER_ORIGIN,
  publishing = process.env.STUDIO_PUBLISH_ENABLED !== '0',
  learnerOriginKey = process.env.STUDIO_LEARNER_ORIGIN_KEY,
  identity = process.env.STUDIO_IDENTITY_ISSUER ? {
    issuer: process.env.STUDIO_IDENTITY_ISSUER, ownerEmail: process.env.STUDIO_OWNER_EMAIL,
    clientID: process.env.STUDIO_IDENTITY_CLIENT_ID,
  } : undefined,
  teamAgent = identity ? createPilotAgent() : undefined } = {}) {
  const restricted = pilot ? agent : teamAgent;
  if (restricted && (!restricted.fileTasks || restricted.github || !pilotModels.includes(restricted.model) ||
    restricted.models?.length !== pilotModels.length || !pilotModels.every(model => restricted.models.includes(model)))) {
    throw new Error('The teammate pilot requires a file-task runner with Terra and Luna only.');
  }
  publishing = publishing && !pilot;
  const origin = creatorOrigin ? new URL(creatorOrigin).origin : undefined;
  const learner = learnerOrigin ? new URL(learnerOrigin) : undefined;
  if (identity && (!origin || pilot || !teamAgent || (!secret && !identity.ownerEmail))) {
    throw new Error('Configure a creator origin, an owner, and the team runner for shared sign-in.');
  }
  if (learner && (!origin || !secret || new URL(origin).host === learner.host)) {
    throw new Error('A separate learner host requires a different creator host and a creator key.');
  }
  const database = identity ? openStudioDatabase(filename) : undefined;
  const accounts = identity && createAccounts(database, { ...identity, origin });
  const studio = createStudio(filename, agent, renderer, { publishing, pilot, database });
  const team = accounts && createStudio(filename, teamAgent, null, { publishing: false, pilot: true, database });
  const operator = { id: null, role: 'owner' };
  const isTeammate = actor => actor.role === 'teammate';
  const restrictedActor = actor => pilot || isTeammate(actor);
  function workspace(actor, id) {
    if (isTeammate(actor)) {
      if (!team.owns(id, actor.id)) throw new InputError('Lesson not found.', 404);
      return team;
    }
    return team?.owns(id) ? team : studio;
  }
  function creatorResult(result, actor) {
    if (!result.brief) return result;
    const { id, status, brief, messages, sources, revisions, repository, thread, threadLink, taskProgress,
      published, publishedPath, publishedUrl } = result;
    return {
      id, status, brief: { minutes: brief.minutes, autoPublish: brief.autoPublish, model: brief.model,
        goal: brief.goal, format: brief.format },
      messages: messages.map(({ id, role, text }) => ({ id, role, text })),
      sources: sources.map(({ name }) => ({ name })),
      revisions: revisions.map(({ id, number, title, assets, media, publishedAt }) => ({
        id, number, title, assets, media, publishedAt,
      })),
      repository: repository ? { status: repository.status, url: repository.url, message: repository.message } : undefined,
      canDiscuss: Boolean(!restrictedActor(actor) && agent.fileTasks && thread),
      threadLink: restrictedActor(actor) ? undefined : threadLink,
      requestsRemaining: (isTeammate(actor) ? team : studio).remainingRequests(), taskProgress, published, publishedPath, publishedUrl,
    };
  }
  const call = async (op, args, actor) => {
    if (restrictedActor(actor) && !pilotOps.has(op)) throw unavailableInPilot();
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new InputError('Invalid arguments.');
    let result;
    if (op === 'create') {
      result = (isTeammate(actor) ? team : studio).create(args, actor.id);
    } else if (op === 'list') {
      if (isTeammate(actor)) result = team.list({}, actor.id);
      else {
        result = studio.list(args);
        if (team) result.lessons.push(...team.list(args).lessons.map(lesson => ({ ...lesson, creatorPath: null })));
        if (accounts) {
          for (const lesson of result.lessons) lesson.accountLabel = accounts.name(lesson.createdBy)
            ?? (lesson.workspace === 'pilot' ? 'Legacy team pilot' : 'Owner');
          result.lessons.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
        }
      }
    } else {
      const target = workspace(actor, args.id);
      if (target === team && !isTeammate(actor) && !pilotOwnerOps.has(op)) throw unavailableInPilot();
      result = await target[op](args);
    }
    if (learner || origin) {
      for (const item of result.lessons ?? [result]) {
        if (item.publishedPath) item.publishedUrl = new URL(item.publishedPath, learner || origin).href;
      }
    }
    return result;
  };
  const mcp = mcpHandler((op, args) => call(op, args, operator));
  const redirect = (res, { location, cookies }) => send(res, 303, 'text/plain', '', {
    Location: location, ...(cookies && { 'Set-Cookie': cookies }),
  });
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://studio.local');
      const { pathname } = url;
      const parts = pathname.split('/').slice(1);
      const isGet = req.method === 'GET' || req.method === 'HEAD';
      const learnerHost = learner?.host === req.headers.host?.toLowerCase();
      if (learnerHost && learnerOriginKey && !same(req.headers['x-lesson-origin-key'], learnerOriginKey)) {
        throw new InputError('Lesson not found.', 404);
      }
      if (!pilot && (!learner || learnerHost) && isGet && parts[0] === 'l' && /^[a-f\d]{32}$/.test(parts[1])) {
        if (parts.length === 2) return serveLesson(res, studio.publicPage(parts[1]), learner || origin || `http://${req.headers.host}`);
        if (parts.length === 5 && parts[2] === 'media') {
          return sendAsset(req, res, studio.publicAsset(parts[1], parts[3], parts[4]), mediaTypes[parts[4]]);
        }
      }
      if (learnerHost) throw new InputError('Lesson not found.', 404);
      if (isGet && demoFiles.has(pathname)) {
        const [file, type] = demoFiles.get(pathname);
        const policy = type.startsWith('text/html') ? {
          'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; media-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        } : {};
        const contents = readFileSync(new URL(file, import.meta.url));
        return send(res, 200, type, pathname === '/demo' ? renderDiagramBlocks(contents.toString('utf8'), false) : contents, policy);
      }
      if (isGet && parts.length === 3 && parts[0] === 'demo' && parts[1] === 'media' && Object.hasOwn(demoAssets, parts[2])) {
        return sendAsset(req, res, demoAssets[parts[2]], mediaTypes[parts[2]]);
      }
      const requestOrigin = req.headers.origin;
      if (!isGet && (req.headers['sec-fetch-site'] === 'cross-site' ||
          (requestOrigin && requestOrigin !== origin &&
            ![`http://${req.headers.host}`, `https://${req.headers.host}`].includes(requestOrigin)))) {
        throw new InputError('Use the creator interface on the same origin.', 403);
      }
      if (accounts) {
        if (isGet && pathname === '/sign-in') return redirect(res, await accounts.begin(url.searchParams.get('next')));
        if (isGet && pathname === '/auth/callback') return redirect(res, await accounts.complete(req.headers, url.searchParams));
        if (req.method === 'POST' && pathname === '/sign-out') return redirect(res, accounts.signOut(req.headers));
      }
      let actor = accounts?.actor(req.headers);
      if (!actor && !secret && !accounts) {
        const host = req.headers.host?.toLowerCase();
        if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host || '')) {
          throw new InputError('Open the local creator interface on loopback.', 403);
        }
        actor = operator;
      } else if (!actor && secret && (same(req.headers.authorization, `Bearer ${secret}`) ||
        same(req.headers.authorization, `Basic ${Buffer.from(`creator:${secret}`).toString('base64')}`))) {
        actor = operator;
      }
      if (!actor) {
        if (accounts && isGet && (['/', '/admin', '/library'].includes(pathname) ||
          (parts[0] === 'preview' && parts.length === 3))) {
          return redirect(res, { location: '/sign-in?next=' + encodeURIComponent(pathname + url.search) });
        }
        if (accounts) return json(res, 401, { error: 'Sign in to Lesson Studio.' });
        return send(res, 401, 'text/plain', 'Creator access requires a key.', { 'WWW-Authenticate': 'Basic realm="Lesson Studio"' });
      }
      const limited = restrictedActor(actor);
      if (limited && (parts[0] === 'sources' || pathname === '/mcp' || pathname === '/admin' ||
        (pilot && ['/library', '/admin.css', '/admin.js'].includes(pathname)))) throw unavailableInPilot();
      if (isGet && staticFiles.has(pathname)) {
        const [file, type] = staticFiles.get(pathname);
        const policy = type === 'text/html'
          ? {
            'Content-Security-Policy': headers['Content-Security-Policy'] + "; img-src 'self' data:; font-src 'self'",
            ...(accounts && { 'Referrer-Policy': 'same-origin' }),
          } : {};
        const mime = type === 'image/png' ? type : type + '; charset=utf-8';
        let contents;
        try { contents = readFileSync(new URL(file, import.meta.url)); }
        catch (error) {
          if (error.code === 'ENOENT' && pathname === '/') throw new InputError('Build the Studio creator with npm run build.', 503);
          throw error;
        }
        return send(res, 200, mime, contents, policy);
      }
      const creatorAsset = pathname.match(/^\/creator\/assets\/[\w-]+\.(js|css|woff2)$/);
      if (isGet && creatorAsset) {
        const type = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff2: 'font/woff2' }[creatorAsset[1]];
        let contents;
        try { contents = readFileSync(new URL(`./dist${pathname}`, import.meta.url)); }
        catch (error) {
          if (error.code === 'ENOENT') throw new InputError('Creator asset not found.', 404);
          throw error;
        }
        return send(res, 200, type, contents);
      }
      if (isGet && pathname === '/api/config') {
        const runner = isTeammate(actor) ? teamAgent : agent;
        return json(res, 200, {
          mode: runner.mode, model: runner.model, models: runner.models, github: runner.github,
          tts: !limited && voice.tts, stt: !limited && voice.stt, publishing: !limited && publishing,
          requestsRemaining: (isTeammate(actor) ? team : studio).remainingRequests(),
          account: actor.email, signInAvailable: Boolean(accounts),
          accountManagement: Boolean(accounts && !limited),
        });
      }
      if (isGet && parts[0] === 'preview') {
        if (parts.length === 3) return serveLesson(res, workspace(actor, parts[1]).previewPage(parts[1], parts[2]), origin || `http://${req.headers.host}`);
        if (parts.length === 5 && parts[3] === 'media') {
          return sendAsset(req, res, workspace(actor, parts[1]).asset(parts[1], parts[2], parts[4]), mediaTypes[parts[4]]);
        }
      }
      if (isGet && parts[0] === 'sources' && parts.length === 3 && /^\d+$/.test(parts[2])) {
        const source = studio.inspect({ id: parts[1], includeSources: true }).sources[Number(parts[2])];
        if (!source) throw new InputError('Source not found.', 404);
        return send(res, 200, 'text/plain; charset=utf-8', source.text);
      }
      if (pathname === '/mcp') {
        if (req.method !== 'POST') return send(res, 405, 'text/plain', 'Use POST.', { Allow: 'POST' });
        const result = await mcp(await jsonBody(req));
        return result ? json(res, 200, result) : send(res, 202, 'text/plain', '');
      }
      if (req.method === 'POST' && parts[0] === 'api' && parts.length === 2) {
        if (ops.has(parts[1])) return json(res, 200, creatorResult(await call(parts[1], await jsonBody(req), actor), actor));
        if (accounts && accountOps.has(parts[1])) {
          if (limited) throw unavailableInPilot();
          const args = await jsonBody(req);
          if (parts[1] === 'inviteAccount') return json(res, 200, accounts.invite(args.email));
          if (parts[1] === 'cancelInvitation') return json(res, 200, accounts.cancelInvite(args.email));
          if (parts[1] === 'setAccountAccess') {
            if (typeof args.disabled !== 'boolean') throw new InputError('Choose whether this account is active.');
            return json(res, 200, accounts.setDisabled(args.id, args.disabled));
          }
          if (parts[1] === 'refillTeamQuota') {
            refillPilotQuota(database, actor.id);
            return json(res, 200, { requestsRemaining: team.remainingRequests() });
          }
          return json(res, 200, { ...accounts.list(), requestsRemaining: team.remainingRequests(),
            activity: pilotActivity(database).map(event => ({ ...event, account: accounts.name(event.actor) })) });
        }
        if (parts[1] === 'diagram') return json(res, 200, { image: diagramImage((await jsonBody(req)).source) });
        if (parts[1] === 'highlight') {
          const { source, language } = await jsonBody(req);
          const { highlightCode } = await import('./dist/lesson-tools/highlight.mjs');
          return json(res, 200, { lines: await highlightCode(source, language) });
        }
        if (limited && ['speak', 'transcribe'].includes(parts[1])) throw unavailableInPilot();
        if (parts[1] === 'speak') {
          return send(res, 200, 'audio/wav', await voice.speak((await jsonBody(req)).text));
        }
        if (parts[1] === 'transcribe') {
          if (req.headers['content-type'] !== 'application/octet-stream') throw new InputError('Send audio bytes.', 415);
          return json(res, 200, await voice.transcribe(await bytes(req, 25_000_000)));
        }
      }
      if (req.method === 'PUT' && parts[0] === 'api' && parts[1] === 'media' && parts.length === 5) {
        if (limited) throw unavailableInPilot();
        const [, , id, revision, kind] = parts;
        if (!Object.hasOwn(mediaTypes, kind)) throw new InputError('Invalid media kind.');
        if (url.searchParams.get('failed') === '1') {
          return json(res, 200, creatorResult(studio.attachMedia({ id, revision, kind }, null), actor));
        }
        if (req.headers['content-type'] !== mediaTypes[kind]) throw new InputError('Invalid media type.', 415);
        const data = await bytes(req, 32_000_000);
        let streams;
        try {
          const probe = exec('ffprobe', ['-v', 'error', '-f', kind === 'video' ? 'mov' : 'mp3',
            '-protocol_whitelist', 'pipe', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', 'pipe:0'],
          { timeout: 6000, maxBuffer: 8000 });
          probe.child.stdin.on('error', () => {});
          probe.child.stdin.end(data);
          streams = (await probe).stdout.trim().split(/\r?\n/);
        } catch { throw new InputError('Media must be a readable MP4 or MP3.'); }
        if (!streams.includes(kind)) throw new InputError('The media file lacks the requested stream.');
        return json(res, 200, creatorResult(studio.attachMedia({ id, revision, kind }, data), actor));
      }
      throw new InputError('Page not found.', 404);
    } catch (error) {
      if (!error.status) console.error(error.message);
      json(res, error.status || 500, { error: error.status ? error.message : 'The service could not complete the request.' });
    }
  });
  return { server, studio };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.STUDIO_HOST || '127.0.0.1';
  if (!['127.0.0.1', '::1', 'localhost'].includes(host) && !process.env.STUDIO_KEY) {
    throw new Error('Set STUDIO_KEY before listening on a network interface.');
  }
  const dir = resolve(process.env.STUDIO_DATA || '.lesson-studio');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const { server } = createApp({ filename: join(dir, 'studio.sqlite') });
  server.listen(Number(process.env.PORT || 4310), host, () => console.log(`Lesson Studio is listening on ${host}:${server.address().port}`));
}
