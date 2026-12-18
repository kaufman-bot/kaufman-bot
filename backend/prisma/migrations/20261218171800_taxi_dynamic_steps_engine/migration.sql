-- Contract migration (design D7): the wizard cursor becomes a string key and
-- the former slot/passenger dictionaries are replaced by the dynamic-step
-- mechanism (tables created in 20261218105627_add_taxi_dynamic_steps).

-- Backfill the string draftStep from the numeric cursor (1→'from',
-- 2→'to', 3→'dyn:<slot step>', 4→'dyn:<pax step>', 5→'svc', 6→'confirm').
-- A missing system step re-anchors the draft to the nearest still-reachable
-- step (the engine re-anchors further on resume). The conversion goes through
-- a temporary column: PostgreSQL forbids subqueries in ALTER ... USING, and
-- the system-step ids live in the taxi_dynamic_steps rows created earlier.
ALTER TABLE "taxi_orders" ADD COLUMN "draftStepStr" TEXT;

UPDATE "taxi_orders"
SET "draftStepStr" = CASE ("draftStep")::int
  WHEN 1 THEN 'from'
  WHEN 2 THEN 'to'
  WHEN 3 THEN COALESCE(
    (SELECT 'dyn:' || id FROM taxi_dynamic_steps WHERE "systemKey" = 'SLOT' ORDER BY "sortOrder" LIMIT 1),
    'to')
  WHEN 4 THEN COALESCE(
    (SELECT 'dyn:' || id FROM taxi_dynamic_steps WHERE "systemKey" = 'PAX' ORDER BY "sortOrder" LIMIT 1),
    'svc')
  WHEN 5 THEN 'svc'
  WHEN 6 THEN 'confirm'
  ELSE 'from'
END;

-- RENAME is a standalone ALTER form and cannot share the statement.
ALTER TABLE "taxi_orders" DROP COLUMN "draftStep";
ALTER TABLE "taxi_orders" RENAME COLUMN "draftStepStr" TO "draftStep";
ALTER TABLE "taxi_orders"
  ALTER COLUMN "draftStep" SET NOT NULL,
  ALTER COLUMN "draftStep" SET DEFAULT 'from';

-- DropForeignKey
ALTER TABLE "taxi_orders" DROP CONSTRAINT "taxi_orders_departureSlotId_fkey";

-- AlterTable
ALTER TABLE "taxi_orders" DROP COLUMN "departureSlotId";

-- DropTable
DROP TABLE "taxi_departure_slots";

-- DropTable
DROP TABLE "taxi_passenger_options";
