import { useEffect, useRef, useState } from 'react';
import { AudioLines, Mic, Square, X } from 'lucide-react';
import type { useRecorder } from './voice';

const meterBars = Array.from({ length: 13 }, (_, index) => index);

function RecordingClock({ startedAt }: { startedAt: number }) {
  const secondsSinceStart = () => Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const [seconds, setSeconds] = useState(secondsSinceStart);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(secondsSinceStart()), 250);
    return () => clearInterval(timer);
  }, [startedAt]);
  return <span className="recording-clock" aria-hidden="true">
    {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
  </span>;
}

function VoiceMeter({ stream }: { stream?: MediaStream }) {
  const orb = useRef<HTMLSpanElement>(null);
  const meter = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!stream || !window.AudioContext || !orb.current || !meter.current) return;
    let context: AudioContext;
    try { context = new AudioContext(); }
    catch { return; }
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    const source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    void context.resume().catch(() => {});
    const samples = new Float32Array(analyser.fftSize);
    const levels = meterBars.map(() => 0);
    const elements = Array.from(meter.current.children);
    const ring = orb.current;
    const timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
      const level = Math.min(1, rms * 9);
      levels.copyWithin(0, 1);
      levels[levels.length - 1] = level;
      ring.style.setProperty('--voice-swell', String(1 + level * .27));
      elements.forEach((bar, index) => {
        if (bar instanceof HTMLElement) bar.style.setProperty('--voice-level', String(.18 + .82 * levels[index]));
      });
    }, 64);
    return () => {
      clearInterval(timer);
      source.disconnect();
      void context.close().catch(() => {});
      ring.style.removeProperty('--voice-swell');
    };
  }, [stream]);

  return <span className="voice-signal" aria-hidden="true">
    <span ref={orb} className="voice-orb" aria-hidden="true">
      {stream ? <Mic size={21} /> : <AudioLines size={21} />}
    </span>
    {stream && <span className="voice-meter" ref={meter} aria-hidden="true">
      {meterBars.map(index => <i key={index} />)}
    </span>}
  </span>;
}

export function VoiceCapture({ state, subject, finish, cancel }: {
  state: ReturnType<typeof useRecorder>['state'];
  subject: 'teaching question' | 'revision notes' | 'lesson brief';
  finish: () => void;
  cancel: () => void;
}) {
  const cancelControl = useRef<HTMLButtonElement>(null);
  useEffect(() => { cancelControl.current?.focus(); }, []);

  useEffect(() => {
    if (state.phase !== 'recording') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog:modal')) {
        event.preventDefault();
        cancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state.phase, cancel]);

  if (state.phase === 'idle') return null;
  const recording = state.phase === 'recording';
  const title = recording ? 'Recording your ' + subject
    : state.phase === 'opening' ? 'Opening microphone' : 'Transcribing your recording';
  return <section className="voice-capture" data-phase={state.phase} aria-label="Voice input">
    <VoiceMeter stream={recording ? state.stream : undefined} />
    <div className="voice-caption" role="status">
      <strong>{title}</strong>
      <span>{recording ? 'Stop to add an editable transcript.' : state.phase === 'opening'
        ? 'Allow microphone access to record.' : 'The text will appear in the composer.'}</span>
    </div>
    {recording && <RecordingClock startedAt={state.startedAt} />}
    <button ref={cancelControl} type="button" className="voice-cancel"
      aria-label="Cancel voice input" title="Cancel voice input" onClick={cancel}>
      <X size={17} aria-hidden="true" />
    </button>
    {recording && <button type="button" className="voice-finish" aria-label="Stop recording" onClick={() => {
      cancelControl.current?.focus();
      finish();
    }}>
      <Square size={14} fill="currentColor" aria-hidden="true" /><span>Stop</span>
    </button>}
  </section>;
}
