const search = document.getElementById('search');
const filter = document.getElementById('filter');
const statusFilter = document.getElementById('status-filter');
const refresh = document.getElementById('refresh');
const trash = document.getElementById('trash');
const list = document.getElementById('lessons');
const summary = document.getElementById('summary');
const loadError = document.getElementById('load-error');
const actionResult = document.getElementById('action-result');
const template = document.getElementById('lesson-row');
const dialog = document.getElementById('confirm-action');
const confirmButton = document.getElementById('confirm-submit');
const formatTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
let lessons = [];
let showingTrash = false;
let loaded = false;
let pendingLoad;
let pendingAction;
let changing = false;
let refreshTeam;
const profile = await fetch('/api/config').then(response => response.ok ? response.json() : {}).catch(() => ({}));
const canManage = location.pathname === '/admin' || profile.accountManagement === true;
trash.hidden = !canManage;
if (!canManage) document.querySelector('.library-heading h1').textContent = 'My lessons';
if (profile.accountManagement) search.placeholder = 'Filter by title or account';

const inProgress = lesson => ['planning', 'building', 'responding'].includes(lesson.status) || lesson.repositoryStatus === 'syncing';
const attention = lesson => lesson.status === 'failed' || lesson.repositoryStatus === 'failed';
const filters = {
  all: () => true,
  live: lesson => Boolean(lesson.publishedPath),
  drafts: lesson => lesson.hasDraft,
  working: inProgress,
  attention,
};
const actions = {
  publish: {
    label: 'Publish draft', message: 'The latest draft will go live at this lesson’s shared URL.',
    result: 'Draft published.',
  },
  unpublish: {
    label: 'Unpublish', message: 'The shared page and its media will become unavailable. You can publish again from the library.',
    result: 'Lesson unpublished.',
  },
  trash: {
    label: 'Move to Trash', message: 'This removes the lesson from the library and takes its shared page offline. Restore it from Trash as a private draft.',
    result: 'Lesson moved to Trash.', danger: true,
  },
  restoreFromTrash: {
    label: 'Restore as draft', message: 'The lesson, revisions, and sources will return to the library as a private draft.',
    result: 'Lesson restored as a draft.',
  },
  deleteFromTrash: {
    label: 'Delete permanently', message: 'This permanently removes the Mentora copy of the lesson, including its conversation, sources, revisions, and hosted media. Manage external GitHub and T3 copies separately.',
    result: 'Lesson permanently deleted.', danger: true,
  },
};

function link(element, href) {
  element.hidden = !href;
  if (href) element.href = href;
}

function tags(lesson) {
  if (lesson.trashedAt) return [['In Trash']];
  const result = [];
  if (lesson.publishedPath) result.push(['Live', 'live']);
  if (lesson.hasDraft) result.push([lesson.publishedPath ? 'Newer draft' : 'Draft']);
  if (lesson.status === 'failed') result.push(['Needs attention', 'attention']);
  if (lesson.repositoryStatus === 'failed') result.push(['GitHub sync failed', 'attention']);
  if (inProgress(lesson)) result.push([lesson.status === 'building' ? 'Building' : 'In progress']);
  if (lesson.status === 'question') result.push(['Waiting for reply']);
  if (lesson.status === 'discussion') result.push(['Conversation ready']);
  return result.length ? result : [['In progress']];
}

function ask(lesson, operation) {
  const action = actions[operation];
  pendingAction = { lesson, operation };
  document.getElementById('confirm-title').textContent = action.label + '?';
  document.getElementById('confirm-description').textContent = lesson.title + '. ' + action.message;
  confirmButton.textContent = action.label;
  confirmButton.classList.toggle('danger', Boolean(action.danger));
  dialog.returnValue = '';
  dialog.showModal();
}

function lessonRow(lesson, expanded) {
  const row = template.content.firstElementChild.cloneNode(true);
  row.dataset.lessonId = lesson.id;
  const creator = row.querySelector('[data-creator]');
  creator.textContent = lesson.title;
  link(creator, lesson.creatorPath);
  const title = row.querySelector('[data-trashed-title]');
  title.textContent = lesson.title;
  title.hidden = Boolean(lesson.creatorPath);
  const count = (value, noun) => value + ' ' + noun + (value === 1 ? '' : 's');
  row.querySelector('.lesson-facts').textContent = [
    lesson.accountLabel, lesson.minutes + ' min', count(lesson.sourceCount, 'source'), count(lesson.revisionCount, 'revision'),
  ].filter(Boolean).join(' · ');
  for (const [label, tone] of tags(lesson)) {
    const tag = document.createElement('span');
    tag.className = 'lesson-tag';
    tag.textContent = label;
    if (tone) tag.dataset.tone = tone;
    row.querySelector('.lesson-tags').append(tag);
  }
  const timestamp = lesson.trashedAt || lesson.updatedAt;
  if (timestamp) {
    const date = row.querySelector('time');
    date.dateTime = timestamp;
    date.textContent = (lesson.trashedAt ? 'Moved to Trash ' : 'Updated ') + formatTime.format(new Date(timestamp));
    date.hidden = false;
  }
  link(row.querySelector('[data-preview]'), lesson.previewPath);
  link(row.querySelector('[data-live]'), lesson.publishedUrl || lesson.publishedPath);
  link(row.querySelector('[data-repository]'), lesson.repositoryUrl);
  const options = !canManage ? [] : lesson.trashedAt ? ['restoreFromTrash', 'deleteFromTrash'] : [
    ...(profile.publishing !== false && lesson.workspace !== 'pilot' && lesson.hasDraft ? ['publish'] : []),
    ...(lesson.workspace !== 'pilot' && lesson.publishedPath ? ['unpublish'] : []),
    ...(!inProgress(lesson) ? ['trash'] : []),
  ];
  const menu = row.querySelector('.lesson-menu');
  menu.hidden = !options.length;
  menu.open = expanded.has(lesson.id);
  menu.querySelector('summary').setAttribute('aria-label', 'Manage ' + lesson.title);
  for (const operation of options) {
    const button = document.createElement('button');
    button.className = actions[operation].danger ? 'danger' : 'secondary';
    button.type = 'button';
    button.dataset.focusKey = operation;
    button.textContent = actions[operation].label;
    button.addEventListener('click', () => ask(lesson, operation));
    menu.querySelector('[data-lesson-actions]').append(button);
  }
  return row;
}

function render() {
  const query = search.value.trim().toLocaleLowerCase();
  const visible = lessons.filter(lesson => (showingTrash || filters[filter.value](lesson)) &&
    [lesson.title, lesson.accountLabel].filter(Boolean).some(value => value.toLocaleLowerCase().includes(query)));
  const expanded = new Set([...list.querySelectorAll('details[open]')].map(menu => menu.closest('li').dataset.lessonId));
  const active = document.activeElement;
  const activeRow = list.contains(active) ? active.closest('li') : null;
  list.replaceChildren(...visible.map(lesson => lessonRow(lesson, expanded)));
  if (activeRow) {
    const row = list.querySelector(`[data-lesson-id="${CSS.escape(activeRow.dataset.lessonId)}"]`);
    const next = row?.querySelector(`[data-focus-key="${CSS.escape(active.dataset.focusKey)}"]`);
    if (next && !next.hidden) next.focus({ preventScroll: true });
    else search.focus({ preventScroll: true });
  }
  if (!loaded) summary.textContent = 'Loading lessons…';
  else if (!lessons.length) summary.textContent = showingTrash
    ? 'Trash is empty.' : 'No saved lessons yet. Start a lesson to see it here.';
  else if (!visible.length) summary.textContent = 'No lessons match. Try another search or status.';
  else summary.textContent = visible.length === lessons.length
    ? `${lessons.length} ${showingTrash ? 'trashed' : 'saved'} ${lessons.length === 1 ? 'lesson' : 'lessons'}`
    : `${visible.length} of ${lessons.length} lessons`;
}

async function request(operation, args, signal) {
  const response = await fetch('/api/' + operation, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args), signal,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || 'Could not complete this request.');
  }
  return response.json();
}

async function load() {
  pendingLoad?.abort();
  const controller = new AbortController();
  pendingLoad = controller;
  refresh.disabled = true;
  try {
    const result = await request('list', { trash: showingTrash }, controller.signal);
    if (pendingLoad !== controller || dialog.open) return;
    loadError.hidden = true;
    if (!loaded || JSON.stringify(result.lessons) !== JSON.stringify(lessons)) {
      lessons = result.lessons;
      loaded = true;
      render();
    }
  } catch {
    if (controller.signal.aborted) return;
    loadError.textContent = 'Could not load the lesson library. Try Refresh.';
    loadError.hidden = false;
    if (!loaded) summary.textContent = 'Lesson list unavailable.';
  } finally {
    if (pendingLoad === controller) {
      pendingLoad = null;
      refresh.disabled = changing;
    }
  }
}

dialog.addEventListener('close', async () => {
  const selected = pendingAction;
  pendingAction = null;
  if (!selected || dialog.returnValue !== 'confirm') return;
  const { lesson, operation } = selected;
  pendingLoad?.abort();
  changing = true;
  refresh.disabled = true;
  trash.disabled = true;
  list.inert = true;
  actionResult.hidden = true;
  loadError.hidden = true;
  try {
    await request(operation, { id: lesson.id, revision: lesson.latestRevision, confirm: lesson.id });
    actionResult.textContent = actions[operation].result;
    actionResult.hidden = false;
    await load();
  } catch (error) {
    loadError.textContent = error.message;
    loadError.hidden = false;
  } finally {
    changing = false;
    refresh.disabled = false;
    trash.disabled = false;
    list.inert = false;
    const row = list.querySelector(`[data-lesson-id="${CSS.escape(lesson.id)}"] .lesson-menu summary`);
    (row ?? search).focus({ preventScroll: true });
  }
});

search.addEventListener('input', render);
filter.addEventListener('change', render);
refresh.addEventListener('click', load);
trash.addEventListener('click', () => {
  showingTrash = !showingTrash;
  trash.setAttribute('aria-pressed', String(showingTrash));
  statusFilter.hidden = showingTrash;
  actionResult.hidden = true;
  lessons = [];
  loaded = false;
  render();
  load();
});
function autoLoad() {
  if (!document.hidden && !pendingLoad && !dialog.open && !changing) load();
  if (!document.hidden) refreshTeam?.();
}
window.addEventListener('pageshow', event => { if (event.persisted) autoLoad(); });
document.addEventListener('visibilitychange', autoLoad);
setInterval(autoLoad, 4000);
if (profile.accountManagement) {
  const team = document.getElementById('team-accounts');
  const refill = document.getElementById('team-refill');
  const notice = document.getElementById('team-result');
  const invite = document.getElementById('team-invite');
  let rosterSnapshot = '';
  let teamLoading = false;
  let teamChanging = false;

  function row(text, action, handler) {
    const item = document.createElement('li');
    item.textContent = text;
    if (action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary';
      button.textContent = action;
      button.addEventListener('click', () => void change(button, handler));
      item.append(' ', button);
    }
    return item;
  }

  async function loadTeam() {
    const { accounts, invitations, requestsRemaining, activity } = await request('accounts', {});
    document.getElementById('team-quota').textContent = requestsRemaining + ' of 5 shared requests left';
    refill.disabled = requestsRemaining > 0;
    const snapshot = JSON.stringify([accounts, invitations, activity]);
    if (snapshot === rosterSnapshot) return;
    rosterSnapshot = snapshot;
    document.getElementById('team-roster').replaceChildren(
      ...accounts.map(account => row(account.email + (account.role === 'owner' ? ' · Owner'
        : account.disabledAt ? ' · Disabled' : ' · Active'),
      account.role === 'owner' ? null : account.disabledAt ? 'Restore access' : 'Revoke access',
      async () => {
        await request('setAccountAccess', { id: account.id, disabled: !account.disabledAt });
        return account.disabledAt ? 'Account access restored.' : 'Account access revoked.';
      })),
      ...invitations.map(invitation => row(invitation.email + ' · Invited until ' + formatTime.format(new Date(invitation.expiresAt)),
        'Cancel invitation', async () => {
          await request('cancelInvitation', { email: invitation.email });
          return 'Invitation cancelled.';
        })),
    );
    document.getElementById('team-activity').replaceChildren(...activity.map(event => row([
      formatTime.format(new Date(event.at)), event.account ?? (event.action === 'refill' ? 'Owner' : 'Legacy team pilot'),
      event.action === 'request' ? 'Used a request' : 'Added five requests', event.balance + ' left',
    ].join(' · '))));
  }

  async function change(button, work) {
    if (teamChanging || teamLoading) return;
    teamChanging = true;
    button.disabled = true;
    try {
      notice.textContent = await work();
      await loadTeam();
    } catch (error) {
      notice.textContent = error.message;
      button.disabled = false;
    } finally {
      teamChanging = false;
      if (button === invite.querySelector('button')) button.disabled = false;
    }
  }

  refill.addEventListener('click', () => void change(refill, async () => {
    const result = await request('refillTeamQuota', {});
    return result.requestsRemaining === 5 ? 'Five requests available.' : 'The current batch still has requests left.';
  }));
  invite.addEventListener('submit', event => {
    event.preventDefault();
    void change(invite.querySelector('button'), async () => {
      const result = await request('inviteAccount', { email: new FormData(invite).get('email') });
      invite.reset();
      return 'Invitation saved. Share ' + result.link + ' with ' + result.email + '.';
    });
  });
  refreshTeam = async () => {
    if (!team.open || teamLoading || teamChanging) return;
    teamLoading = true;
    try { await loadTeam(); }
    catch (error) { notice.textContent = error.message; }
    finally { teamLoading = false; }
  };
  team.addEventListener('toggle', refreshTeam);
  team.hidden = false;
}
await load();
