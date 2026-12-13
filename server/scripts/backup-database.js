/**
 * Back up the database to a file and keep the newest 14 files.
 *
 *   node scripts/backup-database.js
 *
 * Settings: the usual DB_* variables or DATABASE_URL (from server/.env), and
 *   BACKUP_DIR   where to write (default: <project>/../mother-india-backups)
 *   BACKUP_KEEP  how many to keep (default 14)
 *   PG_DUMP      full path to pg_dump if it is not on PATH
 *
 * Restore into an EMPTY database:
 *   pg_restore --no-owner -h localhost -U <user> -d <database> <file.dump>
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const url = process.env.DATABASE_URL;
const name = url ? new URL(url).pathname.slice(1) : process.env.DB_NAME;
const dir = process.env.BACKUP_DIR || path.join(__dirname, '..', '..', '..', 'mother-india-backups');
const keep = Number(process.env.BACKUP_KEEP || 14);
const windowsDefault = 'C:/Program Files/PostgreSQL/16/bin/pg_dump.exe';
const pgDump = process.env.PG_DUMP || (fs.existsSync(windowsDefault) ? windowsDefault : 'pg_dump');

fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
const file = path.join(dir, `${name}_${stamp}.dump`);

// The password goes through the environment, never on the command line.
const env = { ...process.env };
const args = ['-Fc', '-f', file];
if (url) {
  const u = new URL(url);
  env.PGPASSWORD = decodeURIComponent(u.password);
  args.push('-h', u.hostname, '-p', u.port || '5432', '-U', decodeURIComponent(u.username), name);
} else {
  env.PGPASSWORD = process.env.DB_PASSWORD;
  args.push('-h', process.env.DB_HOST || 'localhost', '-p', process.env.DB_PORT || '5432', '-U', process.env.DB_USER, name);
}
execFileSync(pgDump, args, { env, stdio: ['ignore', 'inherit', 'inherit'] });

// An empty database makes a tiny file: warn, and do not delete older good backups.
const listing = execFileSync(pgDump.replace(/pg_dump(\.exe)?$/, 'pg_restore$1'), ['-l', file]).toString();
const tables = (listing.match(/ TABLE DATA /g) || []).length;
console.log(`Backup written: ${file} (${tables} tables)`);
if (tables === 0) {
  console.error('WARNING: this database has no tables. Older backups were kept.');
  process.exit(1);
}

fs.readdirSync(dir)
  .filter((f) => f.startsWith(`${name}_`) && f.endsWith('.dump'))
  .sort()
  .slice(0, -keep)
  .forEach((f) => fs.unlinkSync(path.join(dir, f)));
