import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { refillPilotQuota, remainingPilotRequests } from '../lib/pilot-quota.js';

const [command, filename, ...extra] = process.argv.slice(2);
if (!['status', 'refill'].includes(command) || !filename || extra.length) {
  console.error('Usage: node scripts/pilot-quota.mjs <status|refill> <pilot SQLite file>');
  process.exit(2);
}
if (!existsSync(filename)) {
  console.error('The pilot SQLite file does not exist.');
  process.exit(1);
}

const db = new DatabaseSync(filename, { readOnly: command === 'status' });
try {
  if (command === 'refill') {
    console.log(refillPilotQuota(db) ? 'Added five requests.' : 'The current batch still has requests left.');
  }
  console.log('Shared requests remaining: ' + remainingPilotRequests(db));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
