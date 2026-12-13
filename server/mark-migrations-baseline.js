/**
 * Mark existing migrations as already applied ("baseline").
 *
 * Why: run-all-migrations.js (used by `npm start`) runs every migration not
 * listed in "SequelizeMeta" and STOPS the server if one fails. On a database
 * whose schema was built by index.js / sync(), 44 old migrations fail because
 * they are not safe to re-run (e.g. "constraint already exists"), so the
 * server could not start.
 *
 * What it does: records every migration up to and including BASELINE_UPTO as
 * executed. Newer migrations (159+) still run normally.
 *
 * Run ONCE per existing database (dev, staging, production):
 *   node mark-migrations-baseline.js
 * Safe to run again (already-recorded names are skipped).
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { sequelize } = require('./config/database');

const BASELINE_UPTO = 158; // last migration number that existed before the baseline

function migrationNumber(file) {
  const match = file.match(/^(\d+)_/);
  if (!match) return null;
  const n = Number(match[1]);
  // Date-named files (e.g. 20260609_...) belong to the old set.
  return n > 100000 ? 0 : n;
}

async function main() {
  await sequelize.authenticate();
  await sequelize.query('CREATE TABLE IF NOT EXISTS "SequelizeMeta" (name VARCHAR(255) PRIMARY KEY)');

  const files = fs.readdirSync(path.join(__dirname, 'migrations'))
    .filter((f) => f.endsWith('.js') && f !== 'migrate.js')
    .filter((f) => {
      const n = migrationNumber(f);
      return n === null || n <= BASELINE_UPTO; // un-numbered files are all old
    });

  const [[before]] = await sequelize.query('SELECT COUNT(*)::int AS c FROM "SequelizeMeta"');
  for (const file of files) {
    await sequelize.query(
      'INSERT INTO "SequelizeMeta" (name) VALUES (:file) ON CONFLICT (name) DO NOTHING',
      { replacements: { file } }
    );
  }
  const [[after]] = await sequelize.query('SELECT COUNT(*)::int AS c FROM "SequelizeMeta"');
  const added = after.c - before.c;
  console.log(`Baseline done: ${added} migration(s) newly marked as applied, ${files.length - added} already recorded.`);
  await sequelize.close();
}

main().catch((error) => {
  console.error('Baseline failed:', error.message);
  process.exit(1);
});
