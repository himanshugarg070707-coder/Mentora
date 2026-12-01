import { importPilot } from '../lib/pilot-migration.js';

const [owner, pilot, ...extra] = process.argv.slice(2);
if (!owner || !pilot || extra.length) {
  console.error('Usage: node scripts/import-team-pilot.mjs <owner database> <legacy pilot database>');
  process.exitCode = 2;
} else {
  try {
    console.log(JSON.stringify(importPilot(owner, pilot)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
