import { useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, KeyboardEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { AssistantRuntimeProvider, MessagePrimitive, ThreadPrimitive, useExternalStoreRuntime } from '@assistant-ui/react';
import type { TextMessagePartProps, ThreadMessageLike } from '@assistant-ui/react';
import { ArrowDown, ArrowUp, BookOpen, ChevronDown, CircleHelp, Clock3, ExternalLink, FileText, Layers, LockKeyhole, Mic, Paperclip, Plus, TriangleAlert, Volume2 } from 'lucide-react';
import Markdown from 'react-markdown';
import { errorMessage, getConfig, statuses, threadUrl } from './api';
import type { Config, Lesson, Message } from './api';
import { LessonRevisions, LessonSetup, previewPath } from './panels';
import { ReplyCodeBlock } from './reply-code-block';
import { buildFit, modelLabel } from './models';
import { speakTags, useRecorder, useSpokenReplies } from './voice';
import { VoiceCapture } from './voice-capture';
import { openLesson, useWorkspace } from './workspace';
import './style.css';

type Purpose = 'discuss' | 'build';
const emptyMessages: Message[] = [];
const convertMessage = ({ id, role, text }: Message): ThreadMessageLike => ({
  id, role,
  content: [{ type: 'text', text: role === 'assistant' ? text.replaceAll(speakTags, '$1') : text }],
});

function Brand({ size = 32 }: { size?: number }) {
  return <img src="/lesson-studio.png" width={size} height={size} alt="" />;
}

function AssistantText({ text }: TextMessagePartProps) {
  return <div className="message-markdown"><Markdown skipHtml disallowedElements={['img']}
    components={{ pre: ReplyCodeBlock, a: props => <a {...props} target="_blank" rel="noreferrer" /> }}>{text}</Markdown></div>;
}

function CreatorText({ text }: TextMessagePartProps) {
  return <p className="plain-message">{text}</p>;
}

function AssistantMessage() {
  return <MessagePrimitive.Root asChild>
    <article className="message assistant">
      <Brand size={28} />
      <div className="message-body">
        <span className="sender">Mentora</span>
        <MessagePrimitive.Parts components={{ Text: AssistantText }} />
      </div>
    </article>
  </MessagePrimitive.Root>;
}

function CreatorMessage() {
  return <MessagePrimitive.Root asChild>
    <article className="message user" aria-label="Your message">
      <MessagePrimitive.Parts components={{ Text: CreatorText }} />
    </article>
  </MessagePrimitive.Root>;
}

const messageComponents = { AssistantMessage, UserMessage: CreatorMessage };

function Welcome({ onSample }: { onSample: () => void }) {
  return <div className="welcome">
    <div className="welcome-mark"><Brand size={54} /></div>
    <h1>What should we teach?</h1>
    <p>Start with a topic, a question, or something your students get stuck on.</p>
    <div className="welcome-actions">
      <button type="button" className="quiet-button" onClick={onSample}>
        <CircleHelp size={16} aria-hidden="true" /> Try the plant-growth example
      </button>
      <a href="/demos" className="text-link" target="_blank" rel="noopener">
        Explore demo lessons <ExternalLink size={14} aria-hidden="true" />
      </a>
    </div>
  </div>;
}

function Creator({ config, initial }: { config: Config; initial: Lesson | null }) {
  const workspace = useWorkspace(config, initial);
  const { lesson, draft, acting, waiting, error, requestsRemaining } = workspace;
  const [purpose, setPurpose] = useState<Purpose | null>(null);
  const [spoken, setSpoken] = useState(() => sessionStorage.getItem('studio-speak') === '1');
  const [voiceNotice, setVoiceNotice] = useState('');
  const [fitOverride, setFitOverride] = useState<{ model: string; minutes: number } | null>(null);
  const setup = useRef<HTMLDialogElement>(null);
  const revisions = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const messages = lesson?.messages ?? emptyMessages;
  const latest = lesson?.revisions.at(-1);
  const canDiscuss = Boolean(lesson?.canDiscuss);
  const defaultPurpose = lesson?.status !== 'question' && (latest || lesson?.status === 'discussion') ? 'discuss' : 'build';
  const discuss = canDiscuss && (purpose ?? defaultPurpose) === 'discuss';
  const duration = lesson?.brief.minutes ?? (workspace.duration === 'custom' ? workspace.minutes : workspace.duration);
  const minutes = Number(duration);
  const { recommendation, warning } = buildFit(minutes, workspace.model, config.models);
  const needsOverride = Boolean(warning && (fitOverride?.model !== workspace.model || fitOverride?.minutes !== minutes));
  const taskLink = threadUrl(lesson?.threadLink);
  const hasMessages = messages.length > 0;

  const recorder = useRecorder(text => {
    const field = input.current;
    const start = field?.selectionStart ?? draft.length;
    const before = draft.slice(0, start);
    const after = draft.slice(field?.selectionEnd ?? start);
    const leading = before && !/\s$/.test(before) ? ' ' : '';
    const trailing = after && !/^\s/.test(after) ? ' ' : '';
    const room = 4000 - before.length - after.length - leading.length - trailing.length;
    if (room < 1) {
      workspace.setError('The draft is full. Shorten it before recording again.');
      return;
    }
    const inserted = leading + text.slice(0, room) + trailing;
    workspace.updateDraft(before + inserted + after);
    setVoiceNotice('Transcript added. Edit it before sending.');
    field?.focus();
    requestAnimationFrame(() => field?.setSelectionRange(start + inserted.length, start + inserted.length));
  }, workspace.setError);
  const audio = useSpokenReplies(lesson, config.tts && spoken, workspace.setError);
  const dictating = recorder.state.phase !== 'idle';
  const locked = acting || waiting || dictating;
  const pilot = requestsRemaining !== undefined;
  const quotaUsed = requestsRemaining === 0;
  const sendLabel = discuss ? 'Send question' : latest ? 'Build revision' : config.mode === 'starter' ? 'Send' : 'Build lesson';
  const compactSendLabel = discuss ? 'Ask' : latest ? 'Revise' : config.mode === 'starter' ? 'Send' : 'Build';
  const placeholder = discuss ? 'Ask about this lesson…' : lesson?.status === 'question' ? 'Reply to Mentora…'
    : latest ? 'Describe what should change…' : 'Describe the lesson you want to make…';

  const runtime = useExternalStoreRuntime({
    messages,
    convertMessage,
    isRunning: acting || waiting,
    onNew: async message => {
      const text = message.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('').trim();
      if (text && await workspace.send(text, discuss)) {
        setPurpose(null);
      }
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || quotaUsed || !draft.trim() || (!discuss && needsOverride)) return;
    setVoiceNotice('');
    if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight;
    runtime.thread.append(draft.trim());
  }

  function shortcuts(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing &&
        (event.metaKey || event.ctrlKey || window.matchMedia('(pointer: fine)').matches)) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  function pickSource() {
    fileInput.current?.click();
  }

  function sourceSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void workspace.attach(file);
  }

  function reset() {
    workspace.newLesson();
    setPurpose(null);
    setVoiceNotice('');
    setFitOverride(null);
    input.current?.focus();
  }

  function chooseModel(model: string) {
    workspace.setModel(model);
    setFitOverride(null);
  }

  function playback(next: boolean) {
    setSpoken(next);
    sessionStorage.setItem('studio-speak', next ? '1' : '0');
  }

  const sourceCount = lesson?.sources.length ?? 0;
  const latestSource = lesson?.sources.at(-1)?.name;
  const modelChoices = config.models.length > 1;
  const status = lesson?.status;
  const activity = workspace.reconnecting ? 'Reconnecting to Mentora'
    : waiting ? (lesson?.repository?.status === 'syncing' ? 'Syncing private sources' : statuses[status ?? 'new'])
    : acting ? 'Saving changes'
    : status === 'planned' ? 'Plan ready'
    : status === 'failed' ? 'Task needs attention' : '';
  const progress = waiting && !workspace.reconnecting ? lesson?.taskProgress?.label : undefined;
  const draftStatus = latest && status === 'ready'
    ? (latest.id === lesson?.published ? 'Live' : 'Draft') + ' · Revision ' + latest.number +
      (lesson?.taskProgress?.stage === 'checked' ? ' · ' + lesson.taskProgress.label : '')
    : statuses[status ?? 'new'];

  return <div className="studio-shell">
    <header className="studio-header">
      <a className="wordmark" href="/"><Brand /><span>Mentora</span></a>
      <nav className="studio-nav" aria-label="Mentora">
        <a href={pilot ? (config.account ? '/library' : '/demos') : '/admin'} className="nav-link">
          <BookOpen size={17} aria-hidden="true" />
          <span>{pilot ? (config.account ? 'My lessons' : 'Demo lessons') : 'Lesson library'}</span></a>
        {config.account && <form method="post" action="/sign-out">
          <button type="submit" className="quiet-button" title={config.account}>Sign out</button>
        </form>}
        {!config.account && config.signInAvailable && <a href="/sign-in" className="nav-link">Sign in</a>}
        {lesson && <button type="button" className="quiet-button new-lesson" disabled={locked} onClick={reset} aria-label="New lesson">
          <Plus size={17} aria-hidden="true" /> <span>New lesson</span>
        </button>}
      </nav>
    </header>

    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Root asChild>
        <main className="workspace" aria-label="Lesson conversation">
          {lesson && <div className="lesson-bar">
            <div className="lesson-name">
              {latest && <h1 title={latest.title}>{latest.title}</h1>}
              <p className="lesson-status" data-working={waiting} data-live={status === 'ready' && latest?.id === lesson.published}>
                {draftStatus}
              </p>
            </div>
            <div className="lesson-links">
              {taskLink && <a className="quiet-button thread-link" href={taskLink} target="_blank" rel="noopener"
                aria-label="Open task thread" title="Open task thread">
                <span>Task thread</span><ExternalLink size={15} aria-hidden="true" />
              </a>}
              {latest && <a href={previewPath(lesson.id, latest.id)} className="quiet-button preview-button" target="_blank" rel="noopener">
                Preview <ExternalLink size={14} aria-hidden="true" />
              </a>}
              {latest && <button type="button" className="icon-button" onClick={() => revisions.current?.showModal()}
                aria-label="Lesson revisions" title="Lesson revisions">
                <Layers size={19} aria-hidden="true" />
              </button>}
            </div>
          </div>}

          <div className="thread-area">
            <ThreadPrimitive.Viewport className="viewport" ref={viewport}
              scrollToBottomOnRunStart={false} tabIndex={0} aria-label="Conversation history">
              <div className="transcript" data-empty={!hasMessages} role="log" aria-label="Messages" aria-relevant="additions">
                {!hasMessages && <Welcome onSample={() => {
                  workspace.updateDraft('How do plants build mass?');
                  input.current?.focus();
                }} />}
                <ThreadPrimitive.Messages components={messageComponents} />
              </div>
            </ThreadPrimitive.Viewport>
            <ThreadPrimitive.ScrollToBottom className="jump-button quiet-button" behavior="instant">
              <ArrowDown size={15} aria-hidden="true" /> Jump to latest
            </ThreadPrimitive.ScrollToBottom>
          </div>

          <footer className="composer-dock">
            {activity && <div className="task-area" data-active={waiting || acting}>
              <span className="task-icon" aria-hidden="true"><FileText size={18} /></span>
              <div role="status" className="task-progress">
                <strong>{activity}</strong>
                {progress && <p>{progress}</p>}
              </div>
              {lesson?.status === 'failed' && <button className="quiet-button" type="button" disabled={locked || quotaUsed}
                onClick={() => void workspace.run('retry')}>Retry</button>}
              {lesson?.status === 'planned' && <button className="primary-button" type="button" disabled={locked || quotaUsed}
                onClick={() => void workspace.run('build', { autoPublish: workspace.autoPublish })}>Build lesson</button>}
            </div>}
            {audio.map(url => <audio className="voice-reply" key={url} src={url} controls aria-label="Play Mentora reply" />)}
            {dictating && <VoiceCapture state={recorder.state} finish={recorder.finish}
              subject={discuss ? 'teaching question' : latest ? 'revision notes' : 'lesson brief'} cancel={() => {
              recorder.cancel();
              setVoiceNotice('Recording discarded.');
              input.current?.focus();
            }} />}
            <form className="composer" onSubmit={submit}>
              {(sourceCount > 0 || canDiscuss || modelChoices) && <div className="composer-context">
                {latestSource && <button type="button" className="source-chip" onClick={() => setup.current?.showModal()}
                  title={'Private source: ' + latestSource}
                  aria-label={sourceCount + (sourceCount === 1 ? ' private source: ' : ' private sources. Most recent: ') + latestSource}>
                  <LockKeyhole size={14} aria-hidden="true" /><span>{latestSource}</span>
                  {sourceCount > 1 && <small>+{sourceCount - 1}</small>}
                </button>}
                {modelChoices && <select className="build-model" aria-label="Build model"
                  title="Model for the next build. Discuss uses the existing thread."
                  value={workspace.model} disabled={locked} onChange={event => chooseModel(event.target.value)}>
                  {config.models.map(model => <option value={model} key={model}>{modelLabel(model)}</option>)}
                </select>}
                {canDiscuss && <fieldset className="purpose" disabled={locked}>
                  <legend className="sr-only">Message purpose</legend>
                  <label><input type="radio" name="purpose" checked={discuss} onChange={() => setPurpose('discuss')} />
                    <span>Discuss</span></label>
                  <label><input type="radio" name="purpose" checked={!discuss} onChange={() => setPurpose('build')} />
                    <span>{latest ? 'Revise' : 'Build'}</span></label>
                </fieldset>}
              </div>}
              {!locked && needsOverride && workspace.model && <aside className="model-warning length-change" key={workspace.model}>
                <TriangleAlert size={17} aria-hidden="true" />
                <div>
                  <p role="status" id="build-model-warning">{warning}</p>
                  <div className="model-warning-actions">
                    {recommendation && <button type="button" className="quiet-button" disabled={locked}
                      onClick={() => { chooseModel(recommendation); input.current?.focus(); }}>
                      Switch to {modelLabel(recommendation)}
                    </button>}
                    <button type="button" className="quiet-button" disabled={locked} onClick={() => {
                      if (workspace.model) setFitOverride({ model: workspace.model, minutes });
                      input.current?.focus();
                    }}>Use {modelLabel(workspace.model)} anyway</button>
                  </div>
                </div>
              </aside>}
              <label className="sr-only" htmlFor="message">Your message</label>
              <textarea id="message" ref={input} rows={2} value={draft} maxLength={4000}
                readOnly={acting} placeholder={placeholder} onKeyDown={shortcuts}
                onChange={event => {
                  setVoiceNotice('');
                  workspace.updateDraft(event.target.value);
                }} />
              <input ref={fileInput} type="file" accept=".txt,.md,text/plain,text/markdown" hidden onChange={sourceSelected} />
              <div className="composer-tools">
                <div className="composer-options">
                  {!pilot && <button className="icon-button tool" type="button" disabled={locked} onClick={pickSource}
                    title="Attach source" aria-label="Attach source"><Paperclip size={19} aria-hidden="true" /></button>}
                  {config.stt && <button className="icon-button tool" type="button" disabled={locked}
                    aria-label="Start recording" aria-expanded={dictating} title="Start recording"
                    onClick={() => {
                      setVoiceNotice('');
                      void recorder.start();
                    }}>
                    <Mic size={19} aria-hidden="true" />
                  </button>}
                  {config.tts && <button className="icon-button tool speaker" type="button" aria-label="Speak replies"
                    title="Speak replies" aria-pressed={spoken} onClick={() => playback(!spoken)}>
                    <Volume2 size={19} aria-hidden="true" />
                  </button>}
                  <button type="button" className="quiet-button setup-button" onClick={() => setup.current?.showModal()}
                    aria-label={'Lesson setup, ' + duration + ' minutes'} title="Lesson setup">
                    <Clock3 size={16} aria-hidden="true" /> <span className="length-change" key={duration}>{duration} min</span>
                    <ChevronDown size={13} aria-hidden="true" />
                  </button>
                </div>
                <div className="composer-send">
                  <button className="primary-button send-button" type="submit"
                    disabled={locked || quotaUsed || !draft.trim() || (!discuss && needsOverride)} aria-label={sendLabel}
                    aria-describedby={!locked && !discuss && needsOverride ? 'build-model-warning' : undefined}>
                    <span className="send-label">{sendLabel}</span><span className="short-send-label">{compactSendLabel}</span>
                    <ArrowUp size={17} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </form>
            <p className="composer-note" role="status">
              {pilot ? quotaUsed ? 'All five requests used. Ask the pilot owner to refill the quota.'
                : requestsRemaining + (requestsRemaining === 1 ? ' shared request left' : ' shared requests left')
                : voiceNotice || (config.mode === 'starter' ? 'Local starter · try the plant-growth example'
                  : config.publishing ? '' : 'Preview only')}
            </p>
            {error && <p className="error" role="alert">{error}</p>}
          </footer>
        </main>
      </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>

    <LessonSetup dialog={setup} workspace={workspace} config={config} attach={pickSource} locked={locked}
      recommendation={recommendation} chooseModel={chooseModel}
      spoken={spoken} setSpoken={playback} />
    {lesson && latest && <LessonRevisions key={lesson.id} dialog={revisions} lesson={lesson}
      workspace={workspace} config={config} locked={locked} />}
  </div>;
}

const mount = document.getElementById('creator');
if (!mount) throw new Error('Mentora mount point is missing.');
const root = createRoot(mount);
try {
  const [config, initial] = await Promise.all([getConfig(), openLesson()]);
  root.render(<Creator config={config} initial={initial} />);
} catch (error) {
  root.render(<main className="boot">
    <h1>Mentora could not open</h1>
    <p>{errorMessage(error)}</p>
    <a href={location.href}>Try again</a> · <a href="/admin">Lesson library</a>
  </main>);
}
