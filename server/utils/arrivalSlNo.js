/**
 * Arrival serial numbers (A01, A02, ... A100 ...).
 *
 * Old logic: "read the latest arrival, add 1". Two users saving at the same
 * moment got the SAME number (one save then failed on the unique key), and on
 * any error it returned 'A01', which always collided.
 *
 * New logic: a PostgreSQL SEQUENCE. nextval() is atomic, so every caller gets a
 * different number even under concurrency. Numbers can have small gaps if a
 * save fails after taking a number; they never repeat.
 */

const SEQUENCE = 'arrivals_sl_no_seq';
let ensured = null;

const maxExistingSql = `
  SELECT COALESCE(MAX(CAST(SUBSTRING("slNo" FROM 2) AS BIGINT)), 0) AS max_no
  FROM arrivals
  WHERE "slNo" ~ '^A[0-9]+$'
`;

function format(n) {
  return `A${String(n).padStart(2, '0')}`;
}

async function ensureSequence(sequelize) {
  if (!ensured) {
    ensured = (async () => {
      await sequelize.query(`CREATE SEQUENCE IF NOT EXISTS ${SEQUENCE} START WITH 1 MINVALUE 1`);
      await syncSequenceWithTable(sequelize);
    })().catch((err) => {
      ensured = null; // retry next time
      throw err;
    });
  }
  return ensured;
}

// Move the sequence forward if rows were inserted with higher numbers by other means.
async function syncSequenceWithTable(sequelize) {
  const [[seq]] = await sequelize.query(`SELECT last_value, is_called FROM ${SEQUENCE}`);
  const [[existing]] = await sequelize.query(maxExistingSql);
  const lastHandedOut = seq.is_called ? Number(seq.last_value) : Number(seq.last_value) - 1;
  const maxInTable = Number(existing.max_no);
  if (maxInTable > lastHandedOut) {
    await sequelize.query(`SELECT setval('${SEQUENCE}', :n, true)`, { replacements: { n: maxInTable } });
  }
}

/** Take the next serial number (never repeats). */
async function nextArrivalSlNo() {
  const { sequelize } = require('../config/database');
  await ensureSequence(sequelize);

  for (let attempt = 0; attempt < 3; attempt++) {
    const [[row]] = await sequelize.query(`SELECT nextval('${SEQUENCE}') AS n`);
    const slNo = format(row.n);
    const [[taken]] = await sequelize.query('SELECT COUNT(*)::int AS c FROM arrivals WHERE "slNo" = :slNo', {
      replacements: { slNo }
    });
    if (!taken.c) return slNo;
    // Someone inserted this number without the sequence: catch the sequence up and retry.
    await syncSequenceWithTable(sequelize);
  }
  throw new Error('Could not allocate a unique arrival SL No. Please try again.');
}

/** Show the number the next arrival will probably get (does not reserve it). */
async function previewArrivalSlNo() {
  const { sequelize } = require('../config/database');
  await ensureSequence(sequelize);
  const [[row]] = await sequelize.query(`
    SELECT GREATEST(
      (SELECT CASE WHEN is_called THEN last_value + 1 ELSE last_value END FROM ${SEQUENCE}),
      (${maxExistingSql}) + 1
    ) AS n
  `);
  return format(row.n);
}

/** Create/sync the sequence. Called once at server start (outside any transaction). */
async function ensureArrivalSlNoSequence() {
  const { sequelize } = require('../config/database');
  await ensureSequence(sequelize);
}

module.exports = { nextArrivalSlNo, previewArrivalSlNo, ensureArrivalSlNoSequence };
