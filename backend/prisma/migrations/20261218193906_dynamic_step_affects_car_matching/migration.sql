-- Boolean matching flag replaces the string carAttribute binding (user
-- revision of add-taxi-dynamic-steps): a step now carries
-- `affectsCarMatching` (default false) instead of `carAttribute: 'color'`,
-- keeping the matching mechanics (option label equals the car color) internal.
-- Backfill keeps the seeded example step («Выбор цвета машины») filtering.

-- AlterTable
ALTER TABLE "taxi_dynamic_steps" ADD COLUMN "affectsCarMatching" BOOLEAN NOT NULL DEFAULT false;

-- BackfillData: the example color step keeps its matching behavior.
UPDATE "taxi_dynamic_steps" SET "affectsCarMatching" = true WHERE "carAttribute" = 'color';

-- AlterTable
ALTER TABLE "taxi_dynamic_steps" DROP COLUMN "carAttribute";
