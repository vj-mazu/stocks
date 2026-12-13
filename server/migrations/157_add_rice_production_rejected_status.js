'use strict';

module.exports = {
  up: async (queryInterface) => {
    await queryInterface.sequelize.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'enum_rice_productions_status') THEN
          ALTER TYPE "enum_rice_productions_status" ADD VALUE IF NOT EXISTS 'rejected';
        END IF;
      END $$;
    `);
    await queryInterface.sequelize.query(`
      ALTER TABLE "rice_productions"
        ADD COLUMN IF NOT EXISTS "rejectionRemarks" TEXT;
    `);
  },
  down: async (queryInterface) => {
    await queryInterface.sequelize.query(`
      ALTER TABLE "rice_productions"
        DROP COLUMN IF EXISTS "rejectionRemarks";
    `);
  }
};
