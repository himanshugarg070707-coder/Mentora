import { InputError } from './lesson.js';
import { writeTransaction } from './studio-db.js';

export const pilotModels = Object.freeze(['gpt-6.1-terra', 'gpt-6-luna']);
const batch = 5;

export function initializePilotQuota(db) {
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS pilot_quota (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      remaining INTEGER NOT NULL CHECK (remaining BETWEEN 0 AND ${batch})
    );
    INSERT INTO pilot_quota VALUES (1, ${batch}) ON CONFLICT (id) DO NOTHING;
    CREATE TABLE IF NOT EXISTS pilot_activity (
      id INTEGER PRIMARY KEY, actor TEXT, lesson TEXT,
      action TEXT NOT NULL CHECK (action IN ('request','refill')),
      balance INTEGER NOT NULL, at INTEGER NOT NULL
    );
  `);
}

export function remainingPilotRequests(db) {
  const row = db.prepare('SELECT remaining FROM pilot_quota WHERE id = 1').get();
  if (!row) throw new Error('Start the team pilot before managing its quota.');
  return row.remaining;
}

export function reservePilotRequest(db, { actor = null, lesson = null } = {}) {
  const update = db.prepare('UPDATE pilot_quota SET remaining = remaining - 1 WHERE id = 1 AND remaining > 0 RETURNING remaining').get();
  if (!update) {
    throw new InputError('The team has used all five requests. Ask the pilot owner to refill the quota.', 429);
  }
  db.prepare("INSERT INTO pilot_activity (actor, lesson, action, balance, at) VALUES (?, ?, 'request', ?, ?)")
    .run(actor, lesson, update.remaining, Date.now());
}

export function refillPilotQuota(db, actor = null) {
  remainingPilotRequests(db);
  initializePilotQuota(db);
  return writeTransaction(db, () => {
    const changed = db.prepare('UPDATE pilot_quota SET remaining = ? WHERE id = 1 AND remaining = 0').run(batch).changes;
    if (changed) db.prepare("INSERT INTO pilot_activity (actor, action, balance, at) VALUES (?, 'refill', ?, ?)")
      .run(actor, batch, Date.now());
    return Boolean(changed);
  });
}

export const pilotActivity = db => db.prepare(
  'SELECT actor, lesson, action, balance, at FROM pilot_activity ORDER BY id DESC LIMIT 30',
).all();
