import { useEffect, useRef, useState } from 'react';
import { checkResponse, errorMessage, transcribe } from './api';
import type { Lesson } from './api';

export const speakTags = /<speak>([\s\S]*?)<\/speak>/g;

type Capture =
  | { phase: 'idle' | 'opening' | 'transcribing' }
  | { phase: 'recording'; stream: MediaStream; startedAt: number };

export function useRecorder(onTranscript: (text: string) => void, onError: (text: string) => void) {
  const [state, setState] = useState<Capture>({ phase: 'idle' });
  const capture = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const request = useRef<AbortController | null>(null);
  const callback = useRef(onTranscript);

  useEffect(() => { callback.current = onTranscript; }, [onTranscript]);
  useEffect(() => () => {
    request.current?.abort();
    stream.current?.getTracks().forEach(track => track.stop());
  }, []);

  function finish() {
    if (capture.current?.state !== 'recording') return;
    setState({ phase: 'transcribing' });
    capture.current.stop();
  }

  function cancel() {
    request.current?.abort();
    request.current = null;
    if (capture.current?.state === 'recording') capture.current.stop();
    capture.current = null;
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
    setState({ phase: 'idle' });
  }

  async function start() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setState({ phase: 'opening' });
    onError('');

    try {
      if (!navigator.mediaDevices || !window.MediaRecorder) {
        throw new Error('Microphone recording needs a compatible browser and a secure connection.');
      }
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (controller.signal.aborted) {
        media.getTracks().forEach(track => track.stop());
        return;
      }
      stream.current = media;
      const recorder = new MediaRecorder(media);
      capture.current = recorder;
      const chunks: Blob[] = [];
      recorder.addEventListener('dataavailable', event => chunks.push(event.data));
      const timeout = window.setTimeout(() => {
        if (capture.current === recorder) finish();
      }, 55_000);
      recorder.addEventListener('stop', async () => {
        clearTimeout(timeout);
        media.getTracks().forEach(track => track.stop());
        if (controller.signal.aborted) return;
        stream.current = null;
        capture.current = null;
        setState({ phase: 'transcribing' });
        try {
          const text = await transcribe(new Blob(chunks, { type: recorder.mimeType }), controller.signal);
          if (!text) throw new Error('No speech was detected. Try recording again.');
          callback.current(text);
        } catch (error) {
          if (!controller.signal.aborted) onError(errorMessage(error));
        } finally {
          if (!controller.signal.aborted) {
            request.current = null;
            setState({ phase: 'idle' });
          }
        }
      }, { once: true });
      recorder.addEventListener('error', () => {
        if (controller.signal.aborted) return;
        clearTimeout(timeout);
        cancel();
        onError('The microphone stopped recording. Try again.');
      }, { once: true });
      recorder.start();
      setState({ phase: 'recording', stream: media, startedAt: Date.now() });
    } catch (error) {
      if (!controller.signal.aborted) {
        cancel();
        onError(errorMessage(error));
      }
    }
  }

  return { state, start, finish, cancel };
}

export function useSpokenReplies(lesson: Lesson | null, enabled: boolean, reportError: (text: string) => void) {
  const last = useRef({ lessonId: lesson?.id, id: lesson?.messages.at(-1)?.id });
  const [clips, setClips] = useState<string[]>([]);
  const playback = useRef<AbortController | null>(null);
  const urls = useRef(new Set<string>());
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    const controller = new AbortController();
    playback.current = controller;
    queue.current = Promise.resolve();
    setClips([]);
    return () => {
      controller.abort();
      urls.current.forEach(url => URL.revokeObjectURL(url));
      urls.current.clear();
    };
  }, [lesson?.id, enabled]);

  useEffect(() => {
    const messages = lesson?.messages ?? [];
    const previous = last.current;
    last.current = { lessonId: lesson?.id, id: messages.at(-1)?.id };
    const signal = playback.current?.signal;
    if (!enabled || !signal || previous.lessonId !== lesson?.id || previous.id === last.current.id) return;
    const added = messages.slice(messages.findIndex(item => item.id === previous.id) + 1);
    for (const item of added) {
      if (item.role !== 'assistant') continue;
      for (const [, text] of item.text.matchAll(speakTags)) {
        queue.current = queue.current.then(async () => {
          if (signal.aborted) return;
          const response = await checkResponse(await fetch('/api/speak', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text }),
            signal,
          }));
          const blob = await response.blob();
          if (signal.aborted) return;
          const url = URL.createObjectURL(blob);
          const audio = new Audio(url);
          try {
            await audio.play();
            if (!signal.aborted && !audio.ended) {
              await new Promise<void>(resolve => {
                const finish = () => {
                  audio.removeEventListener('ended', finish);
                  audio.removeEventListener('error', finish);
                  signal.removeEventListener('abort', finish);
                  resolve();
                };
                audio.addEventListener('ended', finish);
                audio.addEventListener('error', finish);
                signal.addEventListener('abort', finish);
              });
            }
            audio.pause();
            URL.revokeObjectURL(url);
          } catch {
            if (signal.aborted) URL.revokeObjectURL(url);
            else {
              urls.current.add(url);
              setClips(current => [...current, url]);
            }
          }
        }).catch(error => {
          if (!signal.aborted) reportError(errorMessage(error));
        });
      }
    }
  }, [lesson, enabled, reportError]);

  return clips;
}
