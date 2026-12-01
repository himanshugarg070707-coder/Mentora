import { useState } from 'react';
import type { RefObject } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { safeUrl } from './api';
import type { Config, Lesson, MediaKind } from './api';
import { modelLabel } from './models';
import type { Workspace } from './workspace';

export function previewPath(lessonId: string, revisionId: string) {
  return '/preview/' + encodeURIComponent(lessonId) + '/' + encodeURIComponent(revisionId);
}

const durations = [
  { value: '5', label: '5 minutes' },
  { value: '15', label: '15 minutes' },
  { value: '40', label: '40 minutes' },
  { value: 'custom', label: 'Custom' },
];

function ClosePanel() {
  return <form method="dialog" className="close-panel">
    <button className="icon-button" aria-label="Close"><X size={20} aria-hidden="true" /></button>
  </form>;
}

export function LessonSetup({ dialog, workspace, config, attach, locked, spoken, setSpoken, recommendation, chooseModel }: {
  dialog: RefObject<HTMLDialogElement | null>;
  workspace: Workspace;
  config: Config;
  attach: () => void;
  locked: boolean;
  spoken: boolean;
  setSpoken: (next: boolean) => void;
  recommendation?: string;
  chooseModel: (model: string) => void;
}) {
  const { lesson, duration, minutes, autoPublish } = workspace;
  const repo = lesson?.repository;
  const repositoryUrl = safeUrl(repo?.url);
  const sourceState = repo?.status === 'failed' ? repo.message
    : repo?.status === 'syncing' ? 'Syncing to the private GitHub repository…'
    : lesson?.sources.length ? (repo?.status === 'synced' ? 'Saved in the private GitHub repository.' : 'Saved privately in Mentora.') : '';
  return <dialog ref={dialog} className="panel" aria-labelledby="setup-title">
    <div className="panel-heading">
      <h2 id="setup-title">Lesson setup</h2>
      <ClosePanel />
    </div>
    <div className="panel-body">
      <fieldset disabled={Boolean(lesson) || locked}>
        <legend>Learning time</legend>
        <div className="duration-options">
          {durations.map(option => <label key={option.value} className="duration-option">
            <input type="radio" value={option.value} name="duration" checked={duration === option.value}
              onChange={() => workspace.setDuration(option.value)} />
            <span>{option.label}</span>
          </label>)}
        </div>
        {duration === 'custom' && <label className="custom-minutes">Minutes
          <input type="number" min="1" max="240" value={minutes} onChange={event => workspace.setMinutes(event.target.value)} />
        </label>}
      </fieldset>
      {recommendation && <div className="model-recommendation length-change" key={recommendation}>
        <p role="status">We recommend <strong>{modelLabel(recommendation)}</strong> for this length.</p>
        {recommendation !== workspace.model && <button type="button" className="quiet-button" disabled={locked}
          onClick={() => chooseModel(recommendation)}>Use {modelLabel(recommendation)}</button>}
      </div>}
      {config.publishing && <label className="check">
        <input type="checkbox" checked={autoPublish} disabled={locked}
          onChange={event => workspace.setAutoPublish(event.target.checked)} />
        Share when checks pass
      </label>}
      {config.tts && <label className="check">
        <input type="checkbox" checked={spoken} onChange={event => setSpoken(event.target.checked)} /> Speak replies
      </label>}
      {config.requestsRemaining === undefined && <section className="panel-section" aria-labelledby="sources-title">
        <h3 id="sources-title">Private sources</h3>
        <p className="muted">Attach plain text or Markdown for the lesson to draw from.</p>
        {Boolean(lesson?.sources.length) && <ul className="source-list">
          {lesson?.sources.map(({ name }, index) => <li key={index}>
            <a href={'/sources/' + encodeURIComponent(lesson.id) + '/' + index} target="_blank" rel="noopener">{name}</a>
          </li>)}
        </ul>}
        {sourceState && <p className="muted" role="status">{sourceState}</p>}
        <div className="panel-actions">
          <button type="button" className="quiet-button" disabled={locked} onClick={attach}>Attach source</button>
          {repositoryUrl && <a className="text-link" href={repositoryUrl} target="_blank" rel="noopener">
            Private GitHub repo <ExternalLink size={14} aria-hidden="true" /></a>}
          {config.github && lesson && !['syncing', 'synced'].includes(repo?.status ?? '') &&
            <button type="button" className="quiet-button" disabled={locked} onClick={() => void workspace.run('syncRepository')}>
              {repo?.status === 'failed' ? 'Retry GitHub sync' : 'Sync to GitHub'}
            </button>}
        </div>
      </section>}
      {workspace.error && <p className="error" role="alert">{workspace.error}</p>}
      <p className="mode">{config.mode === 'starter' ? 'Local starter'
        : config.model ? modelLabel(config.model) + ' by default' : 'Build engine connected'}
        {!config.publishing && ' · Preview only'}
      </p>
    </div>
  </dialog>;
}

export function LessonRevisions({ dialog, lesson, config, workspace, locked }: {
  dialog: RefObject<HTMLDialogElement | null>;
  lesson: Lesson;
  config: Config;
  workspace: Workspace;
  locked: boolean;
}) {
  const [selection, setSelection] = useState('');
  const latest = lesson.revisions.at(-1);
  const item = lesson.revisions.find(revision => revision.id === selection) ?? latest;
  const live = safeUrl(lesson.publishedUrl) ?? lesson.publishedPath;
  const mediaKinds: MediaKind[] = ['video', 'audio'];
  return <dialog ref={dialog} className="panel" aria-labelledby="revisions-title">
    <div className="panel-heading">
      <h2 id="revisions-title">Lesson revisions</h2>
      <ClosePanel />
    </div>
    {item && <div className="panel-body">
      <div className="revision-picker">
        <label htmlFor="revision-select">Revision</label>
        <select id="revision-select" value={item.id} onChange={event => setSelection(event.target.value)}>
          {[...lesson.revisions].reverse().map(revision => <option key={revision.id} value={revision.id}>
            Revision {revision.number}{revision.id === lesson.published ? ' · Live' : ''}
          </option>)}
        </select>
      </div>
      <h3>{item.title}</h3>
      <div className="panel-actions">
        <a className="quiet-button" href={previewPath(lesson.id, item.id)} target="_blank" rel="noopener">Preview selected revision</a>
        {live && <a className="text-link" href={live} target="_blank" rel="noopener">
          Open live lesson <ExternalLink size={14} aria-hidden="true" /></a>}
      </div>
      <div className="panel-actions">
        {config.publishing && item.id !== lesson.published && <button className="primary-button" disabled={locked}
          onClick={() => void workspace.run(item.publishedAt ? 'restore' : 'publish', { revision: item.id })}>
          {item.publishedAt ? 'Restore' : 'Publish'} revision {item.number}
        </button>}
        {lesson.published && <button className="quiet-button" disabled={locked}
          onClick={() => void workspace.run('unpublish')}>Unpublish</button>}
        {config.requestsRemaining === undefined && mediaKinds.filter(kind => item.media.includes(kind) && item.assets[kind] !== 'ready').map(kind =>
          <button className="quiet-button" key={kind} disabled={locked || item.assets[kind] === 'pending'}
            onClick={() => void workspace.run('renderMedia', { revision: item.id, kind })}>
            {item.assets[kind] === 'pending' ? 'Preparing ' : 'Prepare '}{kind}
          </button>)}
      </div>
      {workspace.error && <p className="error" role="alert">{workspace.error}</p>}
    </div>}
  </dialog>;
}
