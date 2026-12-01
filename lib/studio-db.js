import { DatabaseSync } from 'node:sqlite';

export function openStudioDatabase(filename, { legacyPilot = false } = {}) {
  const db = new DatabaseSync(filename);
  try {
    db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS lessons (id TEXT PRIMARY KEY, slug TEXT UNIQUE, state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS media (lesson TEXT, revision TEXT, kind TEXT, data BLOB,
        PRIMARY KEY (lesson, revision, kind));
    `);
    const columns = new Set(db.prepare('PRAGMA table_info(lessons)').all().map(row => row.name));
    if (!columns.has('workspace')) {
      db.exec(`ALTER TABLE lessons ADD COLUMN workspace TEXT NOT NULL DEFAULT '${legacyPilot ? 'pilot' : 'owner'}'
        CHECK (workspace IN ('owner', 'pilot'))`);
    }
    if (!columns.has('created_by')) db.exec('ALTER TABLE lessons ADD COLUMN created_by TEXT');
    db.exec('CREATE INDEX IF NOT EXISTS lessons_workspace_owner ON lessons (workspace, created_by)');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function writeTransaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
