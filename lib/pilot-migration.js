import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { initializePilotQuota, remainingPilotRequests } from './pilot-quota.js';
import { openStudioDatabase, writeTransaction } from './studio-db.js';

export function importPilot(ownerFile, pilotFile) {
  const owner = realpathSync(ownerFile);
  const pilot = realpathSync(pilotFile);
  if (owner === pilot) throw new Error('Use two different databases for this import.');
  const db = openStudioDatabase(owner);
  try {
    db.prepare('ATTACH DATABASE ? AS prior_pilot').run(pathToFileURL(pilot).href + '?mode=ro');
    return writeTransaction(db, () => {
      db.exec('CREATE TABLE IF NOT EXISTS studio_migrations (name TEXT PRIMARY KEY)');
      if (db.prepare("SELECT 1 FROM studio_migrations WHERE name = 'legacy-pilot'").get()) {
        return { imported: false, requestsRemaining: remainingPilotRequests(db) };
      }
      const quota = db.prepare('SELECT remaining FROM prior_pilot.pilot_quota WHERE id = 1').get();
      if (!quota || !Number.isInteger(quota.remaining) || quota.remaining < 0 || quota.remaining > 5) {
        throw new Error('The legacy pilot has no valid quota balance.');
      }
      initializePilotQuota(db);
      if (remainingPilotRequests(db) !== 5 ||
          db.prepare("SELECT 1 FROM lessons WHERE workspace = 'pilot' LIMIT 1").get() ||
          db.prepare('SELECT 1 FROM pilot_activity LIMIT 1').get()) {
        throw new Error('Import the legacy pilot before serving any requests from the combined pilot.');
      }
      const { changes: lessons } = db.prepare(`
        INSERT INTO lessons (id, slug, state, workspace)
        SELECT id, slug, json_set(state, '$.published', null, '$.brief.autoPublish', json('false')), 'pilot'
        FROM prior_pilot.lessons
      `).run();
      const { changes: media } = db.prepare(`
        INSERT INTO media (lesson, revision, kind, data)
        SELECT media.lesson, media.revision, media.kind, media.data
        FROM prior_pilot.media AS media JOIN prior_pilot.lessons AS lesson ON media.lesson = lesson.id
      `).run();
      db.prepare('UPDATE pilot_quota SET remaining = ? WHERE id = 1').run(quota.remaining);
      if (db.prepare("SELECT 1 FROM prior_pilot.sqlite_schema WHERE type = 'table' AND name = 'pilot_activity'").get()) {
        db.exec(`
          INSERT INTO pilot_activity (lesson, action, balance, at)
          SELECT lesson, action, balance, at FROM prior_pilot.pilot_activity ORDER BY id
        `);
      }
      db.exec("INSERT INTO studio_migrations VALUES ('legacy-pilot')");
      return { imported: true, lessons, media, requestsRemaining: quota.remaining };
    });
  } finally {
    db.close();
  }
}
