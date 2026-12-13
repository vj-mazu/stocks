/**
 * Migration 159: drop duplicate indexes.
 *
 * Drops an index listed in utils/duplicateIndexes.js RETIRED only when its
 * keeper exists on the same table with exactly the same definition. On a
 * database where the "duplicate" is the only copy, nothing is dropped.
 */

const { sequelize } = require('../config/database');
const { RETIRED } = require('../utils/duplicateIndexes');

const definitionSql = `
  SELECT tablename, regexp_replace(indexdef, 'INDEX \\S+ ON', 'INDEX ON') AS def
  FROM pg_indexes
  WHERE schemaname = 'public' AND indexname = :name
`;

async function up() {
  let dropped = 0;
  for (const [retired, keeper] of Object.entries(RETIRED)) {
    const [a] = await sequelize.query(definitionSql, { replacements: { name: retired } });
    const [b] = await sequelize.query(definitionSql, { replacements: { name: keeper } });
    if (!a.length || !b.length) continue;
    if (a[0].tablename !== b[0].tablename || a[0].def !== b[0].def) continue;

    // Never drop an index that backs a constraint (primary key / unique constraint).
    const [constraintRows] = await sequelize.query(
      `SELECT 1 FROM pg_constraint WHERE conindid = to_regclass(:qualified)`,
      { replacements: { qualified: `public.${retired}` } }
    );
    if (constraintRows.length) continue;

    await sequelize.query(`DROP INDEX IF EXISTS "${retired}"`);
    dropped++;
  }
  console.log(`  Migration 159: dropped ${dropped} duplicate index(es)`);
}

async function down() {
  // Duplicates add no value; nothing to restore.
}

module.exports = { up, down };
