-- AlterTable
ALTER TABLE "taxi_orders" ADD COLUMN     "dynamicChoices" JSONB;

-- CreateTable
CREATE TABLE "taxi_dynamic_steps" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "carAttribute" TEXT,
    "systemKey" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "taxi_dynamic_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "taxi_dynamic_options" (
    "id" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "value" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "taxi_dynamic_options_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "taxi_dynamic_options_stepId_idx" ON "taxi_dynamic_options"("stepId");

-- AddForeignKey
ALTER TABLE "taxi_dynamic_options" ADD CONSTRAINT "taxi_dynamic_options_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "taxi_dynamic_steps"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Data transfer: existing dictionaries become system dynamic steps (design
-- D7). Every insert is guarded by its source table, so a fresh database
-- stays empty here and the seed creates system steps with variants and the
-- example color step on first start; on a populated database the seed sees
-- a non-empty table and never overwrites the transferred rows.

-- Departure slots → system step «Время выезда» (sortOrder 10)
INSERT INTO "taxi_dynamic_steps" ("id", "title", "carAttribute", "systemKey", "isActive", "sortOrder", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, 'Время выезда', NULL, 'SLOT', true, 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "taxi_departure_slots");

INSERT INTO "taxi_dynamic_options" ("id", "stepId", "label", "value", "isActive", "sortOrder", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, st."id", s."time", NULL, s."isActive", s."sortOrder", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "taxi_departure_slots" s
CROSS JOIN "taxi_dynamic_steps" st
WHERE st."systemKey" = 'SLOT';

-- Passenger options → system step «Количество человек» (sortOrder 20);
-- the count is kept as the machine value and becomes the button label.
INSERT INTO "taxi_dynamic_steps" ("id", "title", "carAttribute", "systemKey", "isActive", "sortOrder", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, 'Количество человек', NULL, 'PAX', true, 20, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "taxi_passenger_options");

INSERT INTO "taxi_dynamic_options" ("id", "stepId", "label", "value", "isActive", "sortOrder", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, st."id", o."count"::text, o."count", o."isActive", o."sortOrder", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "taxi_passenger_options" o
CROSS JOIN "taxi_dynamic_steps" st
WHERE st."systemKey" = 'PAX';

-- Example step «Выбор цвета машины» (sortOrder 30): created only when
-- migrating a populated database (fresh databases get it from the seed,
-- together with the system steps), and only if no step carries the same
-- admin title yet.
INSERT INTO "taxi_dynamic_steps" ("id", "title", "carAttribute", "systemKey", "isActive", "sortOrder", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, 'Выбор цвета машины', 'color', NULL, true, 30, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE (EXISTS (SELECT 1 FROM "taxi_departure_slots") OR EXISTS (SELECT 1 FROM "taxi_passenger_options"))
  AND NOT EXISTS (SELECT 1 FROM "taxi_dynamic_steps" WHERE "title" = 'Выбор цвета машины');

INSERT INTO "taxi_dynamic_options" ("id", "stepId", "label", "value", "isActive", "sortOrder", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, st."id", v."label", NULL, true, v."ord", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES ('белый', 0), ('чёрный', 1), ('серебристый', 2)) AS v("label", "ord")
CROSS JOIN "taxi_dynamic_steps" st
WHERE st."title" = 'Выбор цвета машины';
