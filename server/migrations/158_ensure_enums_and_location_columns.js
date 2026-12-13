'use strict';

module.exports = {
  up: async (queryInterface) => {
    await queryInterface.sequelize.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'enum_users_role') THEN
          ALTER TYPE "enum_users_role" ADD VALUE IF NOT EXISTS 'paddy_supervisor';
        END IF;
        IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'workflow_status') THEN
          ALTER TYPE "workflow_status" ADD VALUE IF NOT EXISTS 'CANCELLED';
        END IF;
        IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'entry_type') THEN
          ALTER TYPE "entry_type" ADD VALUE IF NOT EXISTS 'NEW_PADDY_SAMPLE';
          ALTER TYPE "entry_type" ADD VALUE IF NOT EXISTS 'READY_LORRY';
          ALTER TYPE "entry_type" ADD VALUE IF NOT EXISTS 'LOCATION_SAMPLE';
          ALTER TYPE "entry_type" ADD VALUE IF NOT EXISTS 'RICE_SAMPLE';
        END IF;
      END $$;
    `);
    await queryInterface.sequelize.query(`
      ALTER TABLE "rice_stock_locations"
        ADD COLUMN IF NOT EXISTS "createdBy" INTEGER,
        ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN DEFAULT true;
    `);
    await queryInterface.sequelize.query(`
      ALTER TABLE "arrivals"
        ADD COLUMN IF NOT EXISTS "wbInputType" VARCHAR(50),
        ADD COLUMN IF NOT EXISTS "millWbId" INTEGER,
        ADD COLUMN IF NOT EXISTS "partyWbName" VARCHAR(255),
        ADD COLUMN IF NOT EXISTS "wbStatus" VARCHAR(50) DEFAULT 'none',
        ADD COLUMN IF NOT EXISTS "wbRejectReason" TEXT,
        ADD COLUMN IF NOT EXISTS "placeType" VARCHAR(50),
        ADD COLUMN IF NOT EXISTS "placeWarehouseId" INTEGER,
        ADD COLUMN IF NOT EXISTS "placeKunchinittuId" INTEGER,
        ADD COLUMN IF NOT EXISTS "placeDate" DATE,
        ADD COLUMN IF NOT EXISTS "placeStatus" VARCHAR(50) DEFAULT 'none',
        ADD COLUMN IF NOT EXISTS "placeRejectReason" TEXT;
    `);
  },
  down: async () => {}
};
