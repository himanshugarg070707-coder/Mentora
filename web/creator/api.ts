import { z } from 'zod';

const status = z.enum(['new', 'planning', 'question', 'planned', 'building', 'responding', 'discussion', 'ready', 'failed']);

export const statuses: Record<z.infer<typeof status>, string> = {
  new: 'New lesson',
  planning: 'Planning the lesson',
  question: 'Waiting for your reply',
  planned: 'Ready to build',
  building: 'Building the lesson',
  responding: 'Writing a reply',
  discussion: 'Conversation ready',
  ready: 'Revision ready',
  failed: 'Needs attention',
};

const message = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  text: z.string(),
});

const mediaKinds = z.enum(['audio', 'video']);
const requestsRemaining = z.number().int().nonnegative().optional();
const revision = z.object({
  id: z.string(),
  number: z.number(),
  title: z.string(),
  media: z.array(mediaKinds),
  assets: z.partialRecord(mediaKinds, z.enum(['pending', 'ready', 'failed'])),
  publishedAt: z.string().optional(),
});

const lesson = z.object({
  id: z.string(),
  status,
  brief: z.object({ minutes: z.number(), autoPublish: z.boolean(), model: z.string().optional() }),
  messages: z.array(message),
  sources: z.array(z.object({ name: z.string() })),
  revisions: z.array(revision),
  repository: z.object({
    status: z.string().optional(),
    message: z.string().optional(),
    url: z.string().optional(),
  }).optional(),
  canDiscuss: z.boolean(),
  requestsRemaining,
  threadLink: z.string().nullish(),
  taskProgress: z.object({ stage: z.string(), label: z.string() }).optional(),
  published: z.string().nullish(),
  publishedPath: z.string().nullish(),
  publishedUrl: z.string().optional(),
});

const config = z.object({
  mode: z.string(),
  model: z.string().optional(),
  models: z.array(z.string()).default([]),
  github: z.boolean().default(false),
  publishing: z.boolean(),
  tts: z.boolean().default(false),
  stt: z.boolean().default(false),
  requestsRemaining,
  account: z.string().optional(),
  signInAvailable: z.boolean().optional(),
});

export type Config = z.infer<typeof config>;
export type Lesson = z.infer<typeof lesson>;
export type Message = z.infer<typeof message>;
export type Revision = z.infer<typeof revision>;
export type MediaKind = z.infer<typeof mediaKinds>;
export type LessonOperation = 'create' | 'inspect' | 'source' | 'message' | 'followup' | 'retry' |
  'build' | 'publish' | 'restore' | 'unpublish' | 'renderMedia' | 'syncRepository';

export class RequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Mentora could not complete that request.';
}

export async function checkResponse(response: Response) {
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const details = z.object({ error: z.string() }).safeParse(payload);
    throw new RequestError(details.success ? details.data.error : 'Mentora could not complete that request.', response.status);
  }
  return response;
}

async function decode<S extends z.ZodType>(response: Response, schema: S): Promise<z.infer<S>> {
  await checkResponse(response);
  const payload: unknown = await response.json();
  const result = schema.safeParse(payload);
  if (!result.success) throw new Error('Mentora returned an unreadable response.');
  return result.data;
}

export async function getConfig(signal?: AbortSignal) {
  return decode(await fetch('/api/config', { signal }), config);
}

export async function makeDiagram(source: string, signal: AbortSignal) {
  const { image } = await decode(await fetch('/api/diagram', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source }),
    signal,
  }), z.object({ image: z.string().startsWith('data:image/svg+xml;base64,').nullable() }));
  return image;
}

const highlightedLines = z.array(z.array(z.object({ text: z.string(), color: z.string().optional() })));
export type HighlightedLines = z.infer<typeof highlightedLines>;

export async function highlightReply(source: string, language: string, signal: AbortSignal) {
  const { lines } = await decode(await fetch('/api/highlight', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source, language }),
    signal,
  }), z.object({ lines: highlightedLines.nullable() }));
  return lines;
}

export async function lessonRequest(op: LessonOperation, body: Record<string, unknown>, signal?: AbortSignal) {
  return decode(await fetch('/api/' + op, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  }), lesson);
}

export async function transcribe(blob: Blob, signal: AbortSignal) {
  const result = await decode(await fetch('/api/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: blob,
    signal,
  }), z.object({ text: z.string() }));
  return result.text.trim();
}

export function isBusy(lesson: Lesson | null) {
  return Boolean(lesson && (['planning', 'building', 'responding'].includes(lesson.status) ||
    lesson.repository?.status === 'syncing'));
}

export function threadUrl(link: string | null | undefined) {
  if (!link) return undefined;
  const target = link.match(/\((t3-thread:\/\/[^)]+)\)$/)?.[1] ?? link;
  return safeUrl(target, ['http:', 'https:', 't3-thread:']);
}

export function safeUrl(link: string | undefined, protocols = ['https:', 'http:']) {
  if (!link) return undefined;
  const url = URL.parse(link);
  return url && protocols.includes(url.protocol) ? url.href : undefined;
}
