/**
 * Unit tests of the taxi-order wizard over the dynamic-steps engine
 * (design D2-D5): the cursor is a string `draftStep` key, the active
 * sequence is computed from the admin-edited dynamic steps on every
 * render, and the answers live in the draft's `dynamicChoices` JSON with
 * the legacy passenger/slot mirrors re-derived from it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../../../generated/prisma/client.js';
import { TaxiPlugin } from './taxi.plugin.js';

const makePrismaMock = () => {
  const cityFindMany = vi.fn().mockResolvedValue([]);
  const cityFindUnique = vi.fn();
  const stepFindMany = vi.fn().mockResolvedValue([]);
  const stepFindUnique = vi.fn();
  const optionFindUnique = vi.fn();
  const optionFindMany = vi.fn().mockResolvedValue([]);
  const serviceFindMany = vi.fn().mockResolvedValue([]);
  const serviceFindFirst = vi.fn();
  const orderFindFirst = vi.fn();
  const orderCreate = vi.fn();
  const orderUpdate = vi.fn();
  const orderDelete = vi.fn();
  // The interactive-transaction callback receives the same delegates.
  const instance: any = {};
  const transaction = vi
    .fn()
    .mockImplementation(async (arg: unknown) =>
      typeof arg === 'function' ? arg(instance) : arg,
    );

  Object.assign(instance, {
    taxiCity: { findMany: cityFindMany, findUnique: cityFindUnique },
    taxiDynamicStep: { findMany: stepFindMany, findUnique: stepFindUnique },
    taxiDynamicOption: {
      findUnique: optionFindUnique,
      findMany: optionFindMany,
    },
    taxiExtraService: {
      findMany: serviceFindMany,
      findFirst: serviceFindFirst,
    },
    taxiOrder: {
      findFirst: orderFindFirst,
      create: orderCreate,
      update: orderUpdate,
      delete: orderDelete,
    },
    $transaction: transaction,
  });

  return {
    instance,
    cityFindMany,
    cityFindUnique,
    stepFindMany,
    stepFindUnique,
    optionFindUnique,
    optionFindMany,
    serviceFindMany,
    serviceFindFirst,
    orderFindFirst,
    orderCreate,
    orderUpdate,
    orderDelete,
    transaction,
  };
};

const CITIES = [
  { id: 'c-msk', name: 'Москва', distanceKm: 0, isActive: true },
  { id: 'c-tvr', name: 'Тверь', distanceKm: 167, isActive: true },
  { id: 'c-spb', name: 'Санкт-Петербург', distanceKm: 700, isActive: true },
];

type FixtureOption = {
  id: string;
  label: string;
  value: number | null;
  isActive: boolean;
  sortOrder: number;
  stepId: string;
};

type FixtureStep = {
  id: string;
  title: string;
  systemKey: 'SLOT' | 'PAX' | null;
  affectsCarMatching: boolean;
  isActive: boolean;
  sortOrder: number;
  options: FixtureOption[];
};

const STEP_SLOT: FixtureStep = {
  id: 'step-slot',
  title: 'Время выезда',
  systemKey: 'SLOT',
  affectsCarMatching: false,
  isActive: true,
  sortOrder: 10,
  options: [
    {
      id: 'slot-8',
      label: '08:00',
      value: null,
      isActive: true,
      sortOrder: 0,
      stepId: 'step-slot',
    },
    {
      id: 'slot-12',
      label: '12:00',
      value: null,
      isActive: true,
      sortOrder: 1,
      stepId: 'step-slot',
    },
  ],
};

const STEP_PAX: FixtureStep = {
  id: 'step-pax',
  title: 'Количество человек',
  systemKey: 'PAX',
  affectsCarMatching: false,
  isActive: true,
  sortOrder: 20,
  options: [
    {
      id: 'pax-1',
      label: '1',
      value: 1,
      isActive: true,
      sortOrder: 0,
      stepId: 'step-pax',
    },
    {
      id: 'pax-2',
      label: '2',
      value: 2,
      isActive: true,
      sortOrder: 1,
      stepId: 'step-pax',
    },
  ],
};

const STEP_COLOR: FixtureStep = {
  id: 'step-color',
  title: 'Выбор цвета машины',
  systemKey: null,
  affectsCarMatching: true,
  isActive: true,
  sortOrder: 30,
  options: [
    {
      id: 'color-white',
      label: 'белый',
      value: null,
      isActive: true,
      sortOrder: 0,
      stepId: 'step-color',
    },
    {
      id: 'color-black',
      label: 'чёрный',
      value: null,
      isActive: true,
      sortOrder: 1,
      stepId: 'step-color',
    },
  ],
};

/** Default admin catalog: all three steps active, in sortOrder order. */
const DYN_STEPS = [STEP_SLOT, STEP_PAX, STEP_COLOR];

const SERVICES = [
  {
    id: 'svc-seat',
    name: 'Детское кресло',
    surcharge: 300,
    isCarFeature: true,
    isActive: true,
    sortOrder: 0,
  },
  {
    id: 'svc-music',
    name: 'Музыка в салоне',
    surcharge: 0,
    isCarFeature: true,
    isActive: true,
    sortOrder: 1,
  },
];

const optionRow = (stepId: string, optionId: string) => {
  const step = DYN_STEPS.find((s) => s.id === stepId) as FixtureStep;
  const option = step.options.find((o) => o.id === optionId) as FixtureOption;
  return { ...option, step };
};

/** A dynamic-choice entry as stored in the draft's `dynamicChoices`. */
const choice = (stepId: string, optionId: string) => {
  const row = optionRow(stepId, optionId);
  return {
    stepId,
    stepTitle: row.step.title,
    optionId,
    optionLabel: row.label,
  };
};

const ALL_OPTIONS = DYN_STEPS.flatMap((step) =>
  step.options.map((option) => ({ ...option, step })),
);

const draftRow = (over: Record<string, unknown> = {}) => ({
  id: 'ord-draft',
  userId: 'user-1',
  status: 'DRAFT',
  draftStep: 'from',
  dynamicChoices: [] as unknown[],
  passengerCount: null,
  serviceIds: [] as string[],
  fromCityId: null,
  toCityId: null,
  fromCityName: null,
  toCityName: null,
  departureSlotLabel: null,
  serviceSnapshot: null,
  carSnapshot: null,
  priceBase: null,
  priceTotal: null,
  confirmedAt: null,
  createdAt: new Date(),
  ...over,
});

/** Draft parked at the confirmation step with every dynamic answer given. */
const confirmDraft = (over: Record<string, unknown> = {}) =>
  draftRow({
    draftStep: 'confirm',
    fromCityId: 'c-msk',
    toCityId: 'c-spb',
    serviceIds: ['svc-seat'],
    passengerCount: 2,
    departureSlotLabel: '12:00',
    dynamicChoices: [
      choice('step-slot', 'slot-12'),
      choice('step-pax', 'pax-2'),
      choice('step-color', 'color-black'),
    ],
    ...over,
  });

const userRow = (language: string): User =>
  ({ id: 'user-1', email: 'u@example.com', language }) as User;

const makePriceMatrix = () => ({ pairPrice: vi.fn().mockResolvedValue(4900) });
const makeAssignment = () => ({ findFreeCar: vi.fn().mockResolvedValue(null) });

describe('TaxiPlugin', () => {
  let prisma: ReturnType<typeof makePrismaMock>;
  let priceMatrix: ReturnType<typeof makePriceMatrix>;
  let assignment: ReturnType<typeof makeAssignment>;
  let plugin: TaxiPlugin;

  const ruUser = () => userRow('ru');

  beforeEach(() => {
    vi.clearAllMocks();
    prisma = makePrismaMock();
    priceMatrix = makePriceMatrix();
    assignment = makeAssignment();
    plugin = new TaxiPlugin(
      prisma.instance,
      priceMatrix as never,
      assignment as never,
    );
    prisma.cityFindMany.mockResolvedValue(CITIES);
    prisma.stepFindMany.mockResolvedValue(DYN_STEPS);
    // Respect the where-clause the way the DB would: choiceWrites narrows
    // by ids, liveChoices also by isActive.
    prisma.optionFindMany.mockImplementation(
      async (args?: {
        where?: { id?: { in?: string[] }; isActive?: boolean };
      }) => {
        const ids = args?.where?.id?.in;
        return ALL_OPTIONS.filter(
          (option) =>
            (!ids || ids.includes(option.id)) &&
            (args?.where?.isActive === undefined || option.isActive),
        );
      },
    );
    prisma.serviceFindMany.mockResolvedValue(SERVICES);
    prisma.serviceFindFirst.mockResolvedValue(SERVICES[0]);
    // Safe default: any state transition renders the next step.
    prisma.orderUpdate.mockResolvedValue(draftRow({ draftStep: 'to' }));
  });

  /* ------------------------------ canHandle -------------------------------- */

  describe('canHandle', () => {
    it('claims /taxi text (case-insensitive, trimmed) and taxi: buttons only', () => {
      expect(plugin.canHandle('/taxi', 'TEXT')).toBe(true);
      expect(plugin.canHandle('  /TAXI  ', 'TEXT')).toBe(true);
      expect(plugin.canHandle('hello', 'TEXT')).toBe(false);
      expect(plugin.canHandle('/taxi:extra', 'TEXT')).toBe(false);
      expect(plugin.canHandle('taxi:done', 'BUTTON')).toBe(true);
      expect(plugin.canHandle('taxi:from:c1', 'BUTTON')).toBe(true);
      expect(plugin.canHandle('taxi:opt:o-1', 'BUTTON')).toBe(true);
      expect(plugin.canHandle('settings:language:en', 'BUTTON')).toBe(false);
      expect(plugin.canHandle('confirm:order:1', 'BUTTON')).toBe(false);
    });

    it('declares callback support', () => {
      expect(plugin.handlesCallbacks).toBe(true);
    });
  });

  /* ------------------------------ main menu -------------------------------- */

  describe('main-menu item', () => {
    it('declares localized titles', () => {
      expect(plugin.menu.title).toEqual({ en: 'Taxi', ru: 'Такси' });
      expect(plugin.menu.title.en).toBeTruthy();
      expect(plugin.menu.title.ru).toBeTruthy();
    });

    it('opens by creating a draft and rendering the first step', async () => {
      prisma.orderFindFirst.mockResolvedValue(null);
      prisma.orderCreate.mockResolvedValue(draftRow());

      const reply = (await plugin.menu.open({ user: ruUser() })) as {
        text: string;
        buttons: Array<{ title: string; callbackData: string }>;
      };

      expect(reply.text).toBe('Шаг 1/7: Откуда едем?');
      expect(reply.buttons.map((b) => b.title)).toEqual([
        'Москва',
        'Тверь',
        'Санкт-Петербург',
        'Отмена',
      ]);
      expect(prisma.orderCreate).toHaveBeenCalled();
    });

    it('opens by resuming an existing draft without creating another one', async () => {
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({
          draftStep: 'to',
          fromCityId: 'c-msk',
          fromCityName: 'Москва',
        }),
      );

      const reply = (await plugin.menu.open({ user: ruUser() })) as {
        text: string;
      };

      expect(reply.text).toBe('Шаг 2/7: Куда едем?');
      expect(prisma.orderCreate).not.toHaveBeenCalled();
    });
  });

  /* ------------------------------- start ----------------------------------- */

  describe('/taxi start', () => {
    it('creates a draft and renders step 1 with active cities (ru)', async () => {
      prisma.orderFindFirst.mockResolvedValue(null);
      prisma.orderCreate.mockResolvedValue(draftRow());

      const reply = (await plugin.handle({
        user: ruUser(),
        content: '/taxi',
        kind: 'TEXT',
      })) as {
        text: string;
        buttons: Array<{ title: string; callbackData: string }>;
      };

      expect(reply.text).toBe('Шаг 1/7: Откуда едем?');
      expect(reply.buttons.map((b) => b.title)).toEqual([
        'Москва',
        'Тверь',
        'Санкт-Петербург',
        'Отмена',
      ]);
      expect(reply.buttons[0].callbackData).toBe('taxi:from:c-msk');
      expect(prisma.orderCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user-1',
            status: 'DRAFT',
            draftStep: 'from',
            serviceIds: [],
          }),
        }),
      );
    });

    it('answers "no routes" when no active cities exist', async () => {
      prisma.cityFindMany.mockResolvedValue([]);

      const reply = await plugin.handle({
        user: ruUser(),
        content: '/taxi',
        kind: 'TEXT',
      });

      expect(reply).toBe(
        'Маршруты недоступны: пока нет активных населённых пунктов.',
      );
      expect(prisma.orderCreate).not.toHaveBeenCalled();
    });

    it('resumes mid-wizard on a dynamic step and renders its admin title', async () => {
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({
          draftStep: 'dyn:step-slot',
          fromCityId: 'c-msk',
          toCityId: 'c-tvr',
        }),
      );
      prisma.stepFindUnique.mockResolvedValue(STEP_SLOT);

      const reply = (await plugin.handle({
        user: ruUser(),
        content: '/taxi',
        kind: 'TEXT',
      })) as {
        text: string;
        buttons: Array<{ title: string; callbackData: string }>;
      };

      expect(reply.text).toBe('Шаг 3/7: Время выезда');
      expect(reply.buttons.map((b) => b.callbackData)).toEqual([
        'taxi:opt:slot-8',
        'taxi:opt:slot-12',
        'taxi:back',
        'taxi:cancel',
      ]);
      expect(prisma.orderCreate).not.toHaveBeenCalled();
      expect(prisma.orderUpdate).not.toHaveBeenCalled();
    });

    it('re-anchors a removed-step cursor to the first unanswered step', async () => {
      // The slot step was deactivated mid-flight; the slot answer stays.
      prisma.stepFindMany.mockResolvedValue([STEP_PAX, STEP_COLOR]);
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({
          draftStep: 'dyn:step-slot',
          departureSlotLabel: '12:00',
          dynamicChoices: [choice('step-slot', 'slot-12')],
        }),
      );
      prisma.orderUpdate.mockResolvedValue(
        draftRow({ draftStep: 'dyn:step-pax' }),
      );
      prisma.stepFindUnique.mockResolvedValue(STEP_PAX);

      const reply = (await plugin.handle({
        user: ruUser(),
        content: '/taxi',
        kind: 'TEXT',
      })) as { text: string };

      expect(reply.text).toBe('Шаг 3/6: Количество человек');
      expect(prisma.orderUpdate).toHaveBeenCalledWith({
        where: { id: 'ord-draft' },
        data: { draftStep: 'dyn:step-pax' },
      });
    });

    it('lands on services when every remaining dynamic step is answered', async () => {
      prisma.stepFindMany.mockResolvedValue([STEP_PAX, STEP_COLOR]);
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({
          draftStep: 'dyn:step-slot',
          passengerCount: 2,
          departureSlotLabel: '12:00',
          dynamicChoices: [
            choice('step-slot', 'slot-12'),
            choice('step-pax', 'pax-2'),
            choice('step-color', 'color-black'),
          ],
        }),
      );
      prisma.orderUpdate.mockResolvedValue(draftRow({ draftStep: 'svc' }));

      const reply = (await plugin.handle({
        user: ruUser(),
        content: '/taxi',
        kind: 'TEXT',
      })) as { text: string };

      expect(reply.text).toBe('Шаг 5/6: Доп. услуги (по желанию):');
      expect(prisma.orderUpdate).toHaveBeenCalledWith({
        where: { id: 'ord-draft' },
        data: { draftStep: 'svc' },
      });
    });
  });

  /* --------------------------- step transitions ----------------------------- */

  describe('step transitions', () => {
    it('from → saves the city, moves to step 2 and excludes the departure', async () => {
      prisma.orderFindFirst.mockResolvedValue(draftRow({ draftStep: 'from' }));
      prisma.orderUpdate.mockResolvedValue(
        draftRow({ draftStep: 'to', fromCityId: 'c-msk' }),
      );

      const reply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:from:c-msk',
        kind: 'BUTTON',
      })) as {
        text: string;
        buttons: Array<{ title: string; callbackData: string }>;
      };

      expect(reply.text).toBe('Шаг 2/7: Куда едем?');
      expect(prisma.orderUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            fromCityId: 'c-msk',
            draftStep: 'to',
            toCityId: null,
            dynamicChoices: [],
            passengerCount: null,
            departureSlotLabel: null,
            serviceIds: [],
          }),
        }),
      );
      const toPayloads = reply.buttons
        .map((b) => b.callbackData)
        .filter((p) => p.startsWith('taxi:to:'));
      expect(toPayloads).toEqual(['taxi:to:c-tvr', 'taxi:to:c-spb']);
    });

    it('option chain advances through the dynamic steps into services', async () => {
      // slot-12 → PAX step
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({ draftStep: 'dyn:step-slot' }),
      );
      prisma.optionFindUnique.mockResolvedValue(
        optionRow('step-slot', 'slot-12'),
      );
      prisma.orderUpdate.mockResolvedValueOnce(
        draftRow({
          draftStep: 'dyn:step-pax',
          departureSlotLabel: '12:00',
          dynamicChoices: [choice('step-slot', 'slot-12')],
        }),
      );
      prisma.stepFindUnique.mockResolvedValue(STEP_PAX);
      let reply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:opt:slot-12',
        kind: 'BUTTON',
      })) as { text: string; buttons?: Array<{ title: string }> };
      expect(reply.text).toBe('Шаг 4/7: Количество человек');
      expect(prisma.orderUpdate).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            draftStep: 'dyn:step-pax',
            dynamicChoices: [choice('step-slot', 'slot-12')],
            departureSlotLabel: '12:00',
            passengerCount: null,
            serviceIds: [],
          }),
        }),
      );

      // pax-2 → color step
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({
          draftStep: 'dyn:step-pax',
          departureSlotLabel: '12:00',
          dynamicChoices: [choice('step-slot', 'slot-12')],
        }),
      );
      prisma.optionFindUnique.mockResolvedValue(optionRow('step-pax', 'pax-2'));
      prisma.orderUpdate.mockResolvedValueOnce(
        draftRow({
          draftStep: 'dyn:step-color',
          passengerCount: 2,
          departureSlotLabel: '12:00',
          dynamicChoices: [
            choice('step-slot', 'slot-12'),
            choice('step-pax', 'pax-2'),
          ],
        }),
      );
      prisma.stepFindUnique.mockResolvedValue(STEP_COLOR);
      reply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:opt:pax-2',
        kind: 'BUTTON',
      })) as { text: string };
      expect(reply.text).toBe('Шаг 5/7: Выбор цвета машины');

      // color-black → services
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({
          draftStep: 'dyn:step-color',
          passengerCount: 2,
          departureSlotLabel: '12:00',
          dynamicChoices: [
            choice('step-slot', 'slot-12'),
            choice('step-pax', 'pax-2'),
          ],
        }),
      );
      prisma.optionFindUnique.mockResolvedValue(
        optionRow('step-color', 'color-black'),
      );
      prisma.orderUpdate.mockResolvedValueOnce(
        draftRow({
          draftStep: 'svc',
          passengerCount: 2,
          departureSlotLabel: '12:00',
          dynamicChoices: [
            choice('step-slot', 'slot-12'),
            choice('step-pax', 'pax-2'),
            choice('step-color', 'color-black'),
          ],
        }),
      );
      reply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:opt:color-black',
        kind: 'BUTTON',
      })) as { text: string; buttons: Array<{ title: string }> };
      expect(reply.text).toBe('Шаг 6/7: Доп. услуги (по желанию):');
      expect(reply.buttons?.map((b) => b.title)).toContain('Готово');
    });

    it('answers "nothing to pick" when only the departure city is active', async () => {
      prisma.cityFindMany.mockResolvedValue([CITIES[0]]);
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({ draftStep: 'to', fromCityId: 'c-msk' }),
      );

      const reply = await plugin.handle({
        user: ruUser(),
        content: '/taxi',
        kind: 'TEXT',
      });

      expect(reply).toBe('Сейчас нечего выбрать пунктом назначения.');
    });

    it('toggles a service with the ✓ marker and removes it on second press', async () => {
      prisma.orderFindFirst.mockResolvedValue(draftRow({ draftStep: 'svc' }));
      prisma.orderUpdate
        .mockResolvedValueOnce(
          draftRow({ draftStep: 'svc', serviceIds: ['svc-seat'] }),
        )
        .mockResolvedValueOnce(draftRow({ draftStep: 'svc', serviceIds: [] }));

      const added = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:svc:svc-seat',
        kind: 'BUTTON',
      })) as { buttons: Array<{ title: string }> };
      expect(added.buttons.map((b) => b.title)).toContain(
        '✓ Детское кресло (+300 ₽)',
      );
      expect(prisma.orderUpdate).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: { serviceIds: ['svc-seat'] } }),
      );

      // Second press sees the draft AFTER the first toggle: marker removed.
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({ draftStep: 'svc', serviceIds: ['svc-seat'] }),
      );
      await plugin.handle({
        user: ruUser(),
        content: 'taxi:svc:svc-seat',
        kind: 'BUTTON',
      });
      expect(prisma.orderUpdate).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: { serviceIds: [] } }),
      );
    });
  });

  /* --------------------------- editLast flag (D12) -------------------------- */

  describe('editLast flag (chat-message-editing)', () => {
    it('marks step transitions as in-place edits', async () => {
      prisma.orderFindFirst.mockResolvedValue(draftRow({ draftStep: 'from' }));
      prisma.orderUpdate.mockResolvedValue(
        draftRow({ draftStep: 'dyn:step-slot', fromCityId: 'c-msk' }),
      );
      prisma.stepFindUnique.mockResolvedValue(STEP_SLOT);

      const reply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:from:c-msk',
        kind: 'BUTTON',
      })) as { editLast?: boolean };

      expect(reply.editLast).toBe(true);
    });

    it('marks page navigation and the service toggle as in-place edits', async () => {
      prisma.orderFindFirst.mockResolvedValue(draftRow({ draftStep: 'from' }));
      const pageReply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:page:1',
        kind: 'BUTTON',
      })) as { editLast?: boolean };
      expect(pageReply.editLast).toBe(true);

      prisma.orderFindFirst.mockResolvedValue(draftRow({ draftStep: 'svc' }));
      prisma.orderUpdate.mockResolvedValue(
        draftRow({ draftStep: 'svc', serviceIds: ['svc-seat'] }),
      );
      const toggleReply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:svc:svc-seat:1',
        kind: 'BUTTON',
      })) as { editLast?: boolean };
      expect(toggleReply.editLast).toBe(true);
    });

    it('marks the confirmation screen reached via Готово as an in-place edit', async () => {
      prisma.orderFindFirst.mockResolvedValue(
        confirmDraft({ draftStep: 'svc' }),
      );
      prisma.orderUpdate.mockResolvedValue(confirmDraft());
      prisma.cityFindUnique.mockImplementation(
        async ({ where }) =>
          (
            ({ 'c-msk': CITIES[0], 'c-spb': CITIES[2] }) as Record<
              string,
              unknown
            >
          )[where.id],
      );
      prisma.serviceFindMany.mockResolvedValue([SERVICES[0]]);

      const reply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:done',
        kind: 'BUTTON',
      })) as { text: string; editLast?: boolean };

      expect(reply.text).toContain('Шаг 7/7: Подтверждение');
      expect(reply.editLast).toBe(true);
    });

    it('keeps the /taxi entry and terminal replies as new messages', async () => {
      prisma.orderFindFirst.mockResolvedValue(draftRow({ draftStep: 'from' }));
      const startReply = (await plugin.handle({
        user: ruUser(),
        content: '/taxi',
        kind: 'TEXT',
      })) as { editLast?: boolean };
      expect(startReply.editLast).toBeUndefined();

      prisma.orderFindFirst.mockResolvedValue(draftRow({ draftStep: 'svc' }));
      const cancelReply = await plugin.handle({
        user: ruUser(),
        content: 'taxi:cancel',
        kind: 'BUTTON',
      });
      // Terminal replies are plain strings — no edit flag at all.
      expect(typeof cancelReply).toBe('string');
    });
  });

  /* ---------------------------- navigation flag ----------------------------- */

  describe('navigation flag', () => {
    it('marks the /taxi entry screen as navigation without editLast', async () => {
      prisma.orderFindFirst.mockResolvedValue(draftRow({ draftStep: 'from' }));

      const reply = (await plugin.handle({
        user: ruUser(),
        content: '/taxi',
        kind: 'TEXT',
      })) as { navigation?: boolean; editLast?: boolean };

      expect(reply.navigation).toBe(true);
      expect(reply.editLast).toBeUndefined();
    });

    it('marks step transitions, paging and the confirmation screen as navigation', async () => {
      prisma.orderFindFirst.mockResolvedValue(draftRow({ draftStep: 'from' }));
      const pageReply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:page:1',
        kind: 'BUTTON',
      })) as { navigation?: boolean };
      expect(pageReply.navigation).toBe(true);

      prisma.orderFindFirst.mockResolvedValue(draftRow({ draftStep: 'from' }));
      prisma.orderUpdate.mockResolvedValue(
        draftRow({ draftStep: 'dyn:step-slot', fromCityId: 'c-msk' }),
      );
      prisma.stepFindUnique.mockResolvedValue(STEP_SLOT);
      const stepReply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:from:c-msk',
        kind: 'BUTTON',
      })) as { navigation?: boolean };
      expect(stepReply.navigation).toBe(true);

      prisma.orderFindFirst.mockResolvedValue(
        confirmDraft({ draftStep: 'svc' }),
      );
      prisma.orderUpdate.mockResolvedValue(confirmDraft());
      prisma.cityFindUnique.mockImplementation(
        async ({ where }) =>
          (
            ({ 'c-msk': CITIES[0], 'c-spb': CITIES[2] }) as Record<
              string,
              unknown
            >
          )[where.id],
      );
      prisma.serviceFindMany.mockResolvedValue([SERVICES[0]]);
      const confirmReply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:done',
        kind: 'BUTTON',
      })) as { navigation?: boolean };
      expect(confirmReply.navigation).toBe(true);
    });

    it('keeps terminal replies as plain strings without navigation', async () => {
      prisma.orderFindFirst.mockResolvedValue(null);
      prisma.cityFindMany.mockResolvedValue([]);

      const noCities = await plugin.handle({
        user: ruUser(),
        content: '/taxi',
        kind: 'TEXT',
      });
      expect(typeof noCities).toBe('string');

      prisma.orderFindFirst.mockResolvedValue(draftRow({ draftStep: 'svc' }));
      const cancel = await plugin.handle({
        user: ruUser(),
        content: 'taxi:cancel',
        kind: 'BUTTON',
      });
      expect(typeof cancel).toBe('string');

      prisma.orderFindFirst.mockResolvedValue(
        confirmDraft({ draftStep: 'confirm' }),
      );
      prisma.cityFindUnique.mockResolvedValue(CITIES[0]);
      prisma.serviceFindMany.mockResolvedValue([]);
      priceMatrix.pairPrice.mockResolvedValue(null);
      const noPrice = await plugin.handle({
        user: ruUser(),
        content: 'taxi:confirm',
        kind: 'BUTTON',
      });
      expect(typeof noPrice).toBe('string');
    });
  });

  /* -------------------------- back navigation (D13) ------------------------- */

  describe('back navigation (design D13)', () => {
    it('back from services clears the last dynamic answer', async () => {
      prisma.orderFindFirst.mockResolvedValue(
        confirmDraft({ draftStep: 'svc' }),
      );
      prisma.orderUpdate.mockResolvedValue(
        draftRow({
          draftStep: 'dyn:step-color',
          passengerCount: 2,
          departureSlotLabel: '12:00',
          dynamicChoices: [
            choice('step-slot', 'slot-12'),
            choice('step-pax', 'pax-2'),
          ],
        }),
      );
      prisma.stepFindUnique.mockResolvedValue(STEP_COLOR);

      const reply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:back',
        kind: 'BUTTON',
      })) as { text: string; editLast?: boolean };

      expect(reply.text).toBe('Шаг 5/7: Выбор цвета машины');
      expect(reply.editLast).toBe(true);
      expect(prisma.orderUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'ord-draft' },
          data: expect.objectContaining({
            draftStep: 'dyn:step-color',
            dynamicChoices: [
              choice('step-slot', 'slot-12'),
              choice('step-pax', 'pax-2'),
            ],
            passengerCount: 2,
            departureSlotLabel: '12:00',
          }),
        }),
      );
    });

    it('back from a dynamic step clears its own answer', async () => {
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({
          draftStep: 'dyn:step-pax',
          passengerCount: 2,
          departureSlotLabel: '12:00',
          dynamicChoices: [
            choice('step-slot', 'slot-12'),
            choice('step-pax', 'pax-2'),
          ],
        }),
      );
      prisma.orderUpdate.mockResolvedValue(
        draftRow({
          draftStep: 'dyn:step-slot',
          passengerCount: 2,
          dynamicChoices: [choice('step-pax', 'pax-2')],
        }),
      );
      prisma.stepFindUnique.mockResolvedValue(STEP_SLOT);

      const reply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:back',
        kind: 'BUTTON',
      })) as { text: string };

      expect(reply.text).toBe('Шаг 3/7: Время выезда');
      expect(prisma.orderUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'ord-draft' },
          data: expect.objectContaining({
            draftStep: 'dyn:step-slot',
            dynamicChoices: [choice('step-pax', 'pax-2')],
            passengerCount: 2,
            departureSlotLabel: null,
          }),
        }),
      );
    });

    it('back from a fixed step only rolls the cursor back', async () => {
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({ draftStep: 'to', fromCityId: 'c-msk' }),
      );
      prisma.orderUpdate.mockResolvedValue(
        draftRow({ draftStep: 'from', fromCityId: 'c-msk' }),
      );

      const reply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:back',
        kind: 'BUTTON',
      })) as { text: string };

      expect(reply.text).toBe('Шаг 1/7: Откуда едем?');
      expect(prisma.orderUpdate).toHaveBeenCalledWith({
        where: { id: 'ord-draft' },
        data: { draftStep: 'from' },
      });
    });

    it('shows «Назад» (taxi:back) on page 1 of steps ≥ 2 and page-nav «Назад» on later pages', async () => {
      // Ten cities minus the excluded departure = nine options → two pages.
      prisma.cityFindMany.mockResolvedValue(
        Array.from({ length: 10 }, (_, i) => ({
          id: `c-${i}`,
          name: `Город ${i}`,
          distanceKm: i,
          isActive: true,
        })),
      );
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({ draftStep: 'to', fromCityId: 'c-0' }),
      );
      const page1 = (await plugin.handle({
        user: ruUser(),
        content: '/taxi',
        kind: 'TEXT',
      })) as { buttons: Array<{ title: string; callbackData: string }> };
      expect(page1.buttons.find((b) => b.title === 'Назад')?.callbackData).toBe(
        'taxi:back',
      );

      const page2 = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:page:2',
        kind: 'BUTTON',
      })) as { buttons: Array<{ title: string; callbackData: string }> };
      expect(page2.buttons.find((b) => b.title === 'Назад')?.callbackData).toBe(
        'taxi:page:1',
      );
    });

    it('step 1 has no «Назад» button', async () => {
      prisma.orderFindFirst.mockResolvedValue(null);
      prisma.orderCreate.mockResolvedValue(draftRow());

      const reply = (await plugin.handle({
        user: ruUser(),
        content: '/taxi',
        kind: 'TEXT',
      })) as { buttons: Array<{ title: string; callbackData: string }> };

      expect(reply.buttons.map((b) => b.callbackData)).not.toContain(
        'taxi:back',
      );
      expect(reply.buttons.find((b) => b.title === 'Назад')).toBeUndefined();
    });

    it('re-picking the departure resets every lower-priority answer', async () => {
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({
          draftStep: 'from',
          fromCityId: 'c-msk',
          toCityId: 'c-spb',
          passengerCount: 2,
          departureSlotLabel: '12:00',
          serviceIds: ['svc-seat'],
          dynamicChoices: [
            choice('step-slot', 'slot-12'),
            choice('step-pax', 'pax-2'),
            choice('step-color', 'color-black'),
          ],
        }),
      );
      prisma.orderUpdate.mockResolvedValue(
        draftRow({ draftStep: 'to', fromCityId: 'c-tvr' }),
      );

      const reply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:from:c-tvr',
        kind: 'BUTTON',
      })) as { text: string };

      expect(reply.text).toBe('Шаг 2/7: Куда едем?');
      expect(prisma.orderUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            fromCityId: 'c-tvr',
            draftStep: 'to',
            toCityId: null,
            dynamicChoices: [],
            passengerCount: null,
            departureSlotLabel: null,
            serviceIds: [],
          }),
        }),
      );
    });

    it('re-picking a dynamic option resets the lower dynamic answers', async () => {
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({
          draftStep: 'dyn:step-slot',
          passengerCount: 2,
          departureSlotLabel: '12:00',
          dynamicChoices: [
            choice('step-slot', 'slot-12'),
            choice('step-pax', 'pax-2'),
            choice('step-color', 'color-black'),
          ],
        }),
      );
      prisma.optionFindUnique.mockResolvedValue(
        optionRow('step-slot', 'slot-8'),
      );
      prisma.orderUpdate.mockResolvedValue(
        draftRow({
          draftStep: 'dyn:step-pax',
          dynamicChoices: [choice('step-slot', 'slot-8')],
        }),
      );
      prisma.stepFindUnique.mockResolvedValue(STEP_PAX);

      const reply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:opt:slot-8',
        kind: 'BUTTON',
      })) as { text: string };

      expect(reply.text).toBe('Шаг 4/7: Количество человек');
      expect(prisma.orderUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            draftStep: 'dyn:step-pax',
            dynamicChoices: [choice('step-slot', 'slot-8')],
            passengerCount: null,
            departureSlotLabel: '08:00',
            serviceIds: [],
          }),
        }),
      );
    });

    it('stale presses after a step-back stay inactive', async () => {
      // A from-press while the cursor sits on a dynamic step.
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({ draftStep: 'dyn:step-slot' }),
      );
      const wrongStep = await plugin.handle({
        user: ruUser(),
        content: 'taxi:from:c-msk',
        kind: 'BUTTON',
      });
      expect(String(wrongStep)).toContain('неактивен');

      // Legacy slot/pax payloads of the pre-engine screens have no handler.
      prisma.orderFindFirst.mockResolvedValue(draftRow({ draftStep: 'from' }));
      const legacySlot = await plugin.handle({
        user: ruUser(),
        content: 'taxi:slot:s-12',
        kind: 'BUTTON',
      });
      expect(String(legacySlot)).toContain('неактивен');
      const legacyPax = await plugin.handle({
        user: ruUser(),
        content: 'taxi:pax:o-2',
        kind: 'BUTTON',
      });
      expect(String(legacyPax)).toContain('неактивен');

      // «Назад» itself has no button on step 1, on the confirmation or
      // without an active draft — all stale by definition.
      const fromStepOne = await plugin.handle({
        user: ruUser(),
        content: 'taxi:back',
        kind: 'BUTTON',
      });
      expect(String(fromStepOne)).toContain('неактивен');

      prisma.orderFindFirst.mockResolvedValue(confirmDraft());
      const fromConfirmation = await plugin.handle({
        user: ruUser(),
        content: 'taxi:back',
        kind: 'BUTTON',
      });
      expect(String(fromConfirmation)).toContain('неактивен');

      prisma.orderFindFirst.mockResolvedValue(null);
      const noDraft = await plugin.handle({
        user: ruUser(),
        content: 'taxi:back',
        kind: 'BUTTON',
      });
      expect(String(noDraft)).toContain('неактивен');
      expect(prisma.orderUpdate).not.toHaveBeenCalled();
    });

    it('option presses for another step or an inactive option stay inactive', async () => {
      // The color option while the cursor sits on the slot step.
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({ draftStep: 'dyn:step-slot' }),
      );
      prisma.optionFindUnique.mockResolvedValue(
        optionRow('step-color', 'color-black'),
      );
      const otherStep = await plugin.handle({
        user: ruUser(),
        content: 'taxi:opt:color-black',
        kind: 'BUTTON',
      });
      expect(String(otherStep)).toContain('неактивен');

      // The option row itself was deactivated by the admin.
      prisma.optionFindUnique.mockResolvedValue({
        ...optionRow('step-slot', 'slot-8'),
        isActive: false,
      });
      const offOption = await plugin.handle({
        user: ruUser(),
        content: 'taxi:opt:slot-8',
        kind: 'BUTTON',
      });
      expect(String(offOption)).toContain('неактивен');
      expect(prisma.orderUpdate).not.toHaveBeenCalled();
    });
  });

  /* ------------------------------ confirmation ------------------------------ */

  describe('confirmation', () => {
    const cityMap = () =>
      prisma.cityFindUnique.mockImplementation(
        async ({ where }) =>
          (
            ({ 'c-msk': CITIES[0], 'c-spb': CITIES[2] }) as Record<
              string,
              unknown
            >
          )[where.id],
      );

    it('renders the confirmation summary with the dynamic answers', async () => {
      prisma.orderFindFirst.mockResolvedValue(
        confirmDraft({ draftStep: 'svc' }),
      );
      prisma.orderUpdate.mockResolvedValue(confirmDraft());
      cityMap();
      prisma.serviceFindMany.mockResolvedValue([SERVICES[0]]);

      const reply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:done',
        kind: 'BUTTON',
      })) as { text: string };

      expect(reply.text).toContain('Шаг 7/7: Подтверждение');
      expect(reply.text).toContain('Москва → Санкт-Петербург');
      // One «заголовок: подпись» line per dynamic answer (spec).
      expect(reply.text).toContain('Время выезда: 12:00');
      expect(reply.text).toContain('Количество человек: 2');
      expect(reply.text).toContain('Выбор цвета машины: чёрный');
      expect(reply.text).toContain('Детское кресло');
      // base 4900 + child seat 300
      expect(reply.text).toContain('5200');
      expect(prisma.orderUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ data: { draftStep: 'confirm' } }),
      );
    });

    it('confirms: assigns a car, stores NEW with snapshots and replies success', async () => {
      prisma.orderFindFirst.mockResolvedValue(confirmDraft());
      cityMap();
      prisma.serviceFindMany.mockResolvedValue([SERVICES[0]]);
      assignment.findFreeCar.mockResolvedValue({
        id: 'car-1',
        model: 'Toyota Camry',
        plate: 'А123ВС77',
        color: 'чёрный',
        driver: { fullName: 'Иван Петров', isActive: true },
        features: [],
      });
      const confirmed = {
        ...confirmDraft(),
        status: 'NEW',
        carId: 'car-1',
        priceTotal: 5200,
        carSnapshot: {
          driverName: 'Иван Петров',
          model: 'Toyota Camry',
          plate: 'А123ВС77',
          color: 'чёрный',
        },
      };
      prisma.orderUpdate.mockResolvedValue(confirmed);

      const reply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:confirm',
        kind: 'BUTTON',
      })) as { text: string };

      expect(String(reply)).toContain('Toyota Camry');
      expect(String(reply)).toContain('А123ВС77');
      expect(String(reply)).toContain('Иван Петров');
      expect(String(reply)).toContain('5200');
      // Capacity + features + color (D5) + the transaction client (D11).
      expect(assignment.findFreeCar).toHaveBeenCalledWith(
        2,
        ['svc-seat'],
        'чёрный',
        prisma.instance,
      );
      const updateArgs = prisma.orderUpdate.mock.calls[0][0] as {
        data: Record<string, unknown>;
      };
      expect(updateArgs.data.status).toBe('NEW');
      expect(updateArgs.data.carId).toBe('car-1');
      expect(updateArgs.data.passengerCount).toBe(2);
      expect(updateArgs.data.departureSlotLabel).toBe('12:00');
      expect(updateArgs.data.priceBase).toBe(4900);
      expect(updateArgs.data.priceTotal).toBe(5200);
      expect(updateArgs.data.dynamicChoices).toEqual([
        choice('step-slot', 'slot-12'),
        choice('step-pax', 'pax-2'),
        choice('step-color', 'color-black'),
      ]);
      expect(updateArgs.data.carSnapshot).toMatchObject({
        driverName: 'Иван Петров',
        plate: 'А123ВС77',
      });
    });

    it('refuses when the pair has no price; draft stays untouched', async () => {
      prisma.orderFindFirst.mockResolvedValue(confirmDraft());
      prisma.cityFindUnique.mockResolvedValue(CITIES[0]);
      prisma.serviceFindMany.mockResolvedValue([]);
      priceMatrix.pairPrice.mockResolvedValue(null);

      const reply = await plugin.handle({
        user: ruUser(),
        content: 'taxi:confirm',
        kind: 'BUTTON',
      });

      expect(reply).toBe(
        'Для выбранного маршрута пока не задана цена. Начните заново: /taxi.',
      );
      expect(prisma.orderUpdate).not.toHaveBeenCalled();
    });

    it('refuses when no free car matches; draft remains at the confirmation', async () => {
      prisma.orderFindFirst.mockResolvedValue(confirmDraft());
      cityMap();
      prisma.serviceFindMany.mockResolvedValue([]);
      assignment.findFreeCar.mockResolvedValue(null);

      const reply = await plugin.handle({
        user: ruUser(),
        content: 'taxi:confirm',
        kind: 'BUTTON',
      });

      expect(reply).toContain('нет свободной машины');
      expect(prisma.orderUpdate).not.toHaveBeenCalled();
    });

    it('drops the capacity constraint when the PAX step is deactivated', async () => {
      prisma.stepFindMany.mockResolvedValue([STEP_SLOT, STEP_COLOR]);
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({
          draftStep: 'confirm',
          fromCityId: 'c-msk',
          toCityId: 'c-spb',
          serviceIds: ['svc-seat'],
          departureSlotLabel: '12:00',
          dynamicChoices: [
            choice('step-slot', 'slot-12'),
            choice('step-color', 'color-black'),
          ],
        }),
      );
      cityMap();
      prisma.serviceFindMany.mockResolvedValue([SERVICES[0]]);
      assignment.findFreeCar.mockResolvedValue({
        id: 'car-1',
        model: 'Camry',
        plate: 'А123ВС77',
        color: null,
        driver: { fullName: 'Иван Петров' },
        features: [],
      });
      prisma.orderUpdate.mockResolvedValue(confirmDraft());

      await plugin.handle({
        user: ruUser(),
        content: 'taxi:confirm',
        kind: 'BUTTON',
      });

      expect(assignment.findFreeCar).toHaveBeenCalledWith(
        null,
        ['svc-seat'],
        'чёрный',
        prisma.instance,
      );
    });

    it('drops the color filter when the chosen option is deactivated', async () => {
      // liveChoices only sees the still-active option rows.
      prisma.optionFindMany.mockResolvedValue([
        optionRow('step-slot', 'slot-12'),
        optionRow('step-pax', 'pax-2'),
      ]);
      prisma.orderFindFirst.mockResolvedValue(confirmDraft());
      cityMap();
      prisma.serviceFindMany.mockResolvedValue([SERVICES[0]]);
      assignment.findFreeCar.mockResolvedValue({
        id: 'car-1',
        model: 'Camry',
        plate: 'А123ВС77',
        color: null,
        driver: { fullName: 'Иван Петров' },
        features: [],
      });
      prisma.orderUpdate.mockResolvedValue(confirmDraft());

      await plugin.handle({
        user: ruUser(),
        content: 'taxi:confirm',
        kind: 'BUTTON',
      });

      expect(assignment.findFreeCar).toHaveBeenCalledWith(
        2,
        ['svc-seat'],
        null,
        prisma.instance,
      );
    });
  });

  /* ------------------------------ cancel / stale ---------------------------- */

  describe('cancel and stale buttons', () => {
    it('cancel deletes the draft and confirms the cancellation', async () => {
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({ draftStep: 'dyn:step-slot' }),
      );

      const reply = await plugin.handle({
        user: ruUser(),
        content: 'taxi:cancel',
        kind: 'BUTTON',
      });

      expect(reply).toBe('Визард такси отменён, черновик удалён.');
      expect(prisma.orderDelete).toHaveBeenCalledWith({
        where: { id: 'ord-draft' },
      });
    });

    it('stale press (wrong step) returns the inactive reply and changes nothing', async () => {
      prisma.orderFindFirst.mockResolvedValue(
        draftRow({ draftStep: 'dyn:step-slot' }),
      );

      const reply = await plugin.handle({
        user: ruUser(),
        content: 'taxi:confirm',
        kind: 'BUTTON',
      });

      expect(reply).toContain('Визард такси неактивен');
      expect(prisma.orderUpdate).not.toHaveBeenCalled();
    });

    it('button press without any draft returns the inactive reply', async () => {
      prisma.orderFindFirst.mockResolvedValue(null);

      const reply = await plugin.handle({
        user: ruUser(),
        content: 'taxi:done',
        kind: 'BUTTON',
      });

      expect(reply).toContain('/taxi');
      expect(prisma.orderCreate).not.toHaveBeenCalled();
    });

    it('unknown payload action returns the inactive reply', async () => {
      const reply = await plugin.handle({
        user: ruUser(),
        content: 'taxi:bogus',
        kind: 'BUTTON',
      });
      expect(reply).toContain('неактивен');
    });
  });

  /* ------------------------------- pagination ------------------------------- */

  describe('pagination', () => {
    // design D4: dictionaries longer than PAGE_SIZE render in portions with
    // taxi:page navigation, never exceeding MAX_BUTTONS per message.
    type StepReply = {
      text: string;
      buttons: Array<{ title: string; callbackData: string }>;
      navigation?: boolean;
    };

    const manyCities = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `c-${i}`,
        name: `Город ${i}`,
        distanceKm: i,
        isActive: true,
      }));

    const startAt = async (draftStep: string): Promise<StepReply> => {
      prisma.orderFindFirst.mockResolvedValue(draftRow({ draftStep }));
      return (await plugin.handle({
        user: ruUser(),
        content: '/taxi',
        kind: 'TEXT',
      })) as StepReply;
    };

    it('renders 9 cities as two pages: 7 items + Далее + Отмена and a page suffix', async () => {
      prisma.cityFindMany.mockResolvedValue(manyCities(9));

      const reply = await startAt('from');

      expect(reply.text).toContain('Шаг 1/7');
      expect(reply.text).toContain('страница 1 из 2');
      expect(reply.navigation).toBe(true);
      expect(reply.buttons.map((b) => b.title)).toEqual([
        'Город 0',
        'Город 1',
        'Город 2',
        'Город 3',
        'Город 4',
        'Город 5',
        'Город 6',
        'Далее',
        'Отмена',
      ]);
      expect(reply.buttons.map((b) => b.callbackData)).not.toContain(
        'taxi:from:c-7',
      );
      expect(reply.buttons.map((b) => b.callbackData)).not.toContain(
        'taxi:from:c-8',
      );
    });

    it('keeps the exact title on single-page steps', async () => {
      const reply = await startAt('from');

      expect(reply.text).toBe('Шаг 1/7: Откуда едем?');
    });

    it('navigates pages with taxi:page and shows Назад on page 2 without Далее', async () => {
      prisma.cityFindMany.mockResolvedValue(manyCities(9));

      await startAt('from');
      const page2 = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:page:2',
        kind: 'BUTTON',
      })) as StepReply;

      expect(page2.text).toContain('страница 2 из 2');
      expect(page2.navigation).toBe(true);
      expect(page2.buttons.map((b) => b.title)).toEqual([
        'Город 7',
        'Город 8',
        'Назад',
        'Отмена',
      ]);
    });

    it('keeps every page within MAX_BUTTONS for a huge dictionary', async () => {
      prisma.cityFindMany.mockResolvedValue(manyCities(40));

      let reply = await startAt('from');
      let page = 1;
      for (;;) {
        expect(reply.buttons.length).toBeLessThanOrEqual(12);
        const next = reply.buttons.find(
          (b) => b.callbackData === `taxi:page:${page + 1}`,
        );
        if (!next) {
          break;
        }
        page += 1;
        reply = (await plugin.handle({
          user: ruUser(),
          content: next.callbackData,
          kind: 'BUTTON',
        })) as StepReply;
      }
      expect(page).toBe(6); // ceil(40 / 7)
    });

    it('clamps out-of-range and malformed page presses to the edge pages', async () => {
      prisma.cityFindMany.mockResolvedValue(manyCities(9));

      await startAt('from');
      const last = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:page:99',
        kind: 'BUTTON',
      })) as { text: string };
      expect(last.text).toContain('страница 2 из 2');

      const first = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:page:abc',
        kind: 'BUTTON',
      })) as { text: string };
      expect(first.text).toContain('страница 1 из 2');
    });

    it('svc toggle carries the page and re-renders it with the marker', async () => {
      const twelve = Array.from({ length: 12 }, (_, i) => ({
        id: `svc-${i}`,
        name: `Услуга ${i}`,
        surcharge: 10,
        isCarFeature: false,
        isActive: true,
        sortOrder: i,
      }));
      prisma.serviceFindMany.mockResolvedValue(twelve);
      prisma.serviceFindFirst.mockResolvedValue(twelve[9]);
      prisma.orderFindFirst.mockResolvedValue(draftRow({ draftStep: 'svc' }));
      prisma.orderUpdate.mockResolvedValue(
        draftRow({ draftStep: 'svc', serviceIds: ['svc-9'] }),
      );

      const reply = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:svc:svc-9:2',
        kind: 'BUTTON',
      })) as { text: string; buttons: Array<{ title: string }> };

      expect(prisma.orderUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ data: { serviceIds: ['svc-9'] } }),
      );
      expect(reply.text).toContain('страница 2 из 2');
      expect(reply.buttons.map((b) => b.title)).toContain('✓ Услуга 9 (+10 ₽)');

      // The un-paged payload renders page 1, where the toggled service
      // (page 2) is absent — the marker must not leak onto the wrong page.
      const page1 = (await plugin.handle({
        user: ruUser(),
        content: 'taxi:svc:svc-9',
        kind: 'BUTTON',
      })) as { text: string; buttons: Array<{ title: string }> };
      expect(page1.text).toContain('страница 1 из 2');
      expect(page1.buttons.map((b) => b.title)).not.toContain(
        '✓ Услуга 9 (+10 ₽)',
      );
    });

    it('nav press on the confirmation step and without a draft stays inactive', async () => {
      prisma.orderFindFirst.mockResolvedValue(confirmDraft());
      const stale = await plugin.handle({
        user: ruUser(),
        content: 'taxi:page:2',
        kind: 'BUTTON',
      });
      expect(String(stale)).toContain('неактивен');

      prisma.orderFindFirst.mockResolvedValue(null);
      const noDraft = await plugin.handle({
        user: ruUser(),
        content: 'taxi:page:2',
        kind: 'BUTTON',
      });
      expect(String(noDraft)).toContain('неактивен');
    });
  });

  /* -------------------------------- language -------------------------------- */

  describe('language', () => {
    it('renders en replies for an en user', async () => {
      prisma.orderFindFirst.mockResolvedValue(null);
      prisma.orderCreate.mockResolvedValue(draftRow());

      const reply = (await plugin.handle({
        user: userRow('en'),
        content: '/taxi',
        kind: 'TEXT',
      })) as { text: string };

      expect(reply.text).toBe('Step 1/7: Where do you leave from?');
    });
  });

  /* --------------------------- telegram payload cap -------------------------- */

  describe('callback_data size', () => {
    it('keeps every button payload within the Telegram 64-byte limit', async () => {
      prisma.orderFindFirst.mockResolvedValue(draftRow({ draftStep: 'from' }));
      prisma.orderCreate.mockResolvedValue(draftRow());
      prisma.orderUpdate.mockResolvedValue(
        draftRow({ draftStep: 'dyn:step-slot', fromCityId: 'c-msk' }),
      );
      prisma.stepFindUnique.mockResolvedValue(STEP_SLOT);
      prisma.optionFindUnique.mockResolvedValue(
        optionRow('step-slot', 'slot-8'),
      );

      for (const content of [
        '/taxi',
        'taxi:from:c-msk',
        'taxi:to:c-tvr',
        'taxi:opt:slot-8',
        'taxi:opt:slot-12',
        'taxi:page:12',
        'taxi:svc:svc-seat:99',
      ]) {
        const reply = (await plugin.handle({
          user: ruUser(),
          content,
          kind: content === '/taxi' ? 'TEXT' : 'BUTTON',
        })) as { buttons?: Array<{ callbackData: string }> };
        for (const button of reply.buttons ?? []) {
          expect(
            Buffer.byteLength(button.callbackData, 'utf8'),
          ).toBeLessThanOrEqual(64);
        }
      }

      // design D3: the option payload is 'taxi:opt:' + the option id — with
      // a full 36-char cuid it stays well within the Telegram cap.
      expect(
        Buffer.byteLength(`taxi:opt:${'a'.repeat(36)}`, 'utf8'),
      ).toBeLessThanOrEqual(64);
    });
  });
});
