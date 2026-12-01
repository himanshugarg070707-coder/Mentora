import { useEffect, useRef, useState } from 'react';
import { errorMessage, getConfig, isBusy, lessonRequest, RequestError } from './api';
import type { Config, Lesson, LessonOperation } from './api';

const presets = ['5', '15', '40'];
const draftKey = (id?: string) => 'studio-draft:' + (id ?? 'new');

function rememberLesson(id?: string) {
  if (id) sessionStorage.setItem('lesson', id);
  else sessionStorage.removeItem('lesson');
  const url = new URL(location.href);
  url.searchParams.delete('new');
  if (id) url.searchParams.set('lesson', id);
  else url.searchParams.delete('lesson');
  if (url.href !== location.href) history.replaceState(null, '', url);
}

export async function openLesson() {
  const url = new URL(location.href);
  if (url.searchParams.has('new')) {
    rememberLesson();
    return null;
  }
  const id = url.searchParams.get('lesson') || sessionStorage.getItem('lesson');
  if (!id) return null;
  try {
    const lesson = await lessonRequest('inspect', { id });
    rememberLesson(lesson.id);
    return lesson;
  } catch (error) {
    if (!(error instanceof RequestError) || error.status !== 404) throw error;
    rememberLesson();
    return null;
  }
}

export function useWorkspace(config: Config, initial: Lesson | null) {
  const [lesson, setLesson] = useState(initial);
  const [draft, setDraft] = useState(() => sessionStorage.getItem(draftKey(initial?.id)) ?? '');
  const [duration, setDuration] = useState(initial && presets.includes(String(initial.brief.minutes))
    ? String(initial.brief.minutes) : initial ? 'custom' : '5');
  const [minutes, setMinutes] = useState(initial ? String(initial.brief.minutes) : '20');
  const [model, setModel] = useState(() => config.models.find(item => item === initial?.brief.model) ?? config.model);
  const [autoPublish, setAutoPublish] = useState(initial?.brief.autoPublish ?? config.publishing);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState('');
  const [reconnecting, setReconnecting] = useState(false);
  const [requestsRemaining, setRequestsRemaining] = useState(initial?.requestsRemaining ?? config.requestsRemaining);
  const foreground = useRef(false);
  const current = useRef(initial);
  const waiting = isBusy(lesson);
  const buildModel = config.models.includes(model ?? '') ? model : undefined;
  const polling = waiting || Boolean(lesson?.revisions.some(item => Object.values(item.assets).includes('pending')));
  const id = lesson?.id;
  const pilot = config.requestsRemaining !== undefined;

  useEffect(() => {
    if (!pilot || acting || polling) return;
    const controller = new AbortController();
    async function refreshQuota() {
      try {
        const next = await getConfig(controller.signal);
        if (!controller.signal.aborted && !foreground.current) setRequestsRemaining(next.requestsRemaining);
      } catch {
        return;
      }
    }
    const timer = window.setInterval(refreshQuota, 10_000);
    window.addEventListener('focus', refreshQuota);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refreshQuota);
      controller.abort();
    };
  }, [acting, pilot, polling]);

  useEffect(() => {
    if (!id || !polling || acting) return;
    const controller = new AbortController();
    let timer: number;
    const poll = async () => {
      try {
        const next = await lessonRequest('inspect', { id }, controller.signal);
        if (!controller.signal.aborted && !foreground.current && current.current?.id === id) {
          current.current = next;
          setLesson(next);
          setRequestsRemaining(next.requestsRemaining);
          setReconnecting(false);
        }
      } catch {
        if (!controller.signal.aborted) setReconnecting(true);
      }
      if (!controller.signal.aborted) timer = window.setTimeout(poll, 1000);
    };
    timer = window.setTimeout(poll, 1000);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [id, polling, acting]);

  function updateDraft(text: string) {
    setDraft(text);
    const key = draftKey(current.current?.id);
    if (text) sessionStorage.setItem(key, text);
    else sessionStorage.removeItem(key);
  }

  function commit(next: Lesson) {
    const previous = current.current;
    current.current = next;
    setReconnecting(false);
    if (next.id !== previous?.id) {
      const pending = sessionStorage.getItem(draftKey(previous?.id));
      if (pending !== null) {
        sessionStorage.setItem(draftKey(next.id), pending);
        sessionStorage.removeItem(draftKey(previous?.id));
      }
      rememberLesson(next.id);
    }
    setLesson(next);
    setRequestsRemaining(next.requestsRemaining);
  }

  async function ensureLesson() {
    if (current.current) return current.current;
    const created = await lessonRequest('create', { minutes: duration === 'custom' ? minutes : duration, autoPublish, model: buildModel });
    commit(created);
    return created;
  }

  async function act(operation: () => Promise<void>) {
    if (foreground.current) return false;
    foreground.current = true;
    setActing(true);
    setError('');
    setReconnecting(false);
    try {
      await operation();
      return true;
    } catch (failure) {
      if (pilot && failure instanceof RequestError && failure.status === 429) setRequestsRemaining(0);
      setError(errorMessage(failure));
      return false;
    } finally {
      foreground.current = false;
      setActing(false);
    }
  }

  async function send(text: string, discuss: boolean) {
    return act(async () => {
      const { id: lessonId } = await ensureLesson();
      const next = await lessonRequest(discuss ? 'followup' : 'message', discuss
        ? { id: lessonId, text } : { id: lessonId, text, autoPublish, model: buildModel });
      commit(next);
      if (!discuss) setAutoPublish(next.brief.autoPublish);
      updateDraft('');
    });
  }

  async function attach(file: File) {
    return act(async () => {
      if (!/\.(?:txt|md)$/i.test(file.name)) throw new Error('Choose a .txt or .md file.');
      if (file.size > 120_000) throw new Error('Choose a smaller text file.');
      const text = await file.text();
      if (text.length > 30_000) throw new Error('Choose a text file with 30,000 characters or fewer.');
      const { id: lessonId } = await ensureLesson();
      commit(await lessonRequest('source', { id: lessonId, name: file.name, text }));
    });
  }

  async function run(op: LessonOperation, extra: Record<string, unknown> = {}) {
    if (!current.current) return false;
    const lessonId = current.current.id;
    return act(async () => {
      const next = await lessonRequest(op, { id: lessonId, ...extra });
      commit(next);
      if (op === 'unpublish' || op === 'build') setAutoPublish(next.brief.autoPublish);
    });
  }

  function newLesson() {
    current.current = null;
    rememberLesson();
    setLesson(null);
    setDraft(sessionStorage.getItem(draftKey()) ?? '');
    setDuration('5');
    setMinutes('20');
    setModel(config.model);
    setAutoPublish(config.publishing);
    setError('');
    setReconnecting(false);
  }

  return {
    lesson, draft, duration, minutes, model, autoPublish, acting, waiting, reconnecting, error, setError, requestsRemaining,
    updateDraft, setDuration, setMinutes, setModel, setAutoPublish, send, attach, run, newLesson,
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
