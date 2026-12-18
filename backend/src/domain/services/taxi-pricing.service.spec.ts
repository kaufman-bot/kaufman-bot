import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { TaxiPricingService } from './taxi-pricing.service.js';

/** Asserts the promise rejects with a domain error carrying code+message. */
const expectDomainError = async (
  promise: Promise<unknown>,
  code: string,
  message: string,
): Promise<void> => {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AppError);
  expect((caught as AppError).code).toBe(code);
  expect((caught as AppError).message).toBe(message);
};

const makePrismaMock = () => {
  const cityFindMany = vi.fn().mockResolvedValue([]);
  const cityPriceUpsert = vi.fn().mockResolvedValue({});
  const transaction = vi.fn().mockImplementation(async (ops) => ops);

  return {
    instance: {
      taxiCity: { findMany: cityFindMany },
      taxiCityPrice: { upsert: cityPriceUpsert },
      $transaction: transaction,
    } as any,
    cityFindMany,
    cityPriceUpsert,
    transaction,
  };
};

/** Seeded-like route: 7 cities along Moscow → Saint-Petersburg. */
const ROUTE = [
  { id: 'c-msk', name: 'Москва', distanceKm: 0, isActive: true },
  { id: 'c-tvr', name: 'Тверь', distanceKm: 167, isActive: true },
  { id: 'c-vv', name: 'Вышний Волочёк', distanceKm: 297, isActive: true },
  { id: 'c-blg', name: 'Бологое', distanceKm: 377, isActive: true },
  { id: 'c-vgd', name: 'Великий Новгород', distanceKm: 531, isActive: true },
  { id: 'c-chd', name: 'Чудово', distanceKm: 585, isActive: true },
  { id: 'c-spb', name: 'Санкт-Петербург', distanceKm: 700, isActive: true },
];

describe('TaxiPricingService', () => {
  let prisma: ReturnType<typeof makePrismaMock>;
  let service: TaxiPricingService;

  beforeEach(() => {
    vi.clearAllMocks();
    prisma = makePrismaMock();
    service = new TaxiPricingService(prisma.instance);
  });

  describe('autoCalc', () => {
    it('fills every pair proportionally; the extreme pair is exact', async () => {
      prisma.cityFindMany.mockResolvedValue(ROUTE);

      const result = await service.autoCalc({ price: 4900 });

      // 7 cities → C(7,2) = 21 unordered pairs
      expect(result.pairs).toBe(21);
      expect(prisma.transaction).toHaveBeenCalledTimes(1);
      const ops = prisma.cityPriceUpsert.mock.calls.map(
        ([arg]) =>
          arg as {
            where: {
              fromCityId_toCityId: { fromCityId: string; toCityId: string };
            };
            update: { price: number };
            create: { price: number };
          },
      );
      expect(ops).toHaveLength(21);

      const priceOf = (a: string, b: string) => {
        const op = ops.find(
          (o) =>
            (o.where.fromCityId_toCityId.fromCityId === a &&
              o.where.fromCityId_toCityId.toCityId === b) ||
            (o.where.fromCityId_toCityId.fromCityId === b &&
              o.where.fromCityId_toCityId.toCityId === a),
        );
        return op?.create.price;
      };

      // Extreme pair: round(700 × 4900/700) = 4900 exactly
      expect(priceOf('c-msk', 'c-spb')).toBe(4900);
      // pricePerKm = 7: Тверь (167 км) → СПб (700 км): round(533 × 7) = 3731
      expect(priceOf('c-tvr', 'c-spb')).toBe(3731);
      // Тверь → Вышний Волочёк: round(130 × 7) = 910
      expect(priceOf('c-tvr', 'c-vv')).toBe(910);
      // Neighbours share the normalized ordering where required
      const mskChd = ops.find(
        (o) =>
          (o.where.fromCityId_toCityId.fromCityId === 'c-chd' &&
            o.where.fromCityId_toCityId.toCityId === 'c-msk') ||
          (o.where.fromCityId_toCityId.fromCityId === 'c-msk' &&
            o.where.fromCityId_toCityId.toCityId === 'c-chd'),
      );
      expect(mskChd).toBeDefined();
      // Москва → Чудово: round(585 × 7) = 4095
      expect(mskChd?.create.price).toBe(4095);
    });

    it('overwrites existing prices instead of summing', async () => {
      prisma.cityFindMany.mockResolvedValue(ROUTE.slice(0, 3));

      await service.autoCalc({ price: 700 });

      const ops = prisma.cityPriceUpsert.mock.calls.map(
        ([arg]) => arg as { update: { price: number } },
      );
      // 3 cities → 3 pairs, every op overwrites (update branch present)
      expect(ops).toHaveLength(3);
      for (const op of ops) {
        expect(op.update).toEqual({ price: expect.any(Number) });
      }
    });

    it('rejects when fewer than two active cities exist (400)', async () => {
      prisma.cityFindMany.mockResolvedValue([ROUTE[0]]);
      await expectDomainError(
        service.autoCalc({ price: 100 }),
        ERROR_CODES.TAXI_AUTO_CALC_CITIES,
        ERROR_MESSAGES.TAXI_AUTO_CALC_CITIES,
      );
      prisma.cityFindMany.mockResolvedValue([]);
      await expectDomainError(
        service.autoCalc({ price: 100 }),
        ERROR_CODES.TAXI_AUTO_CALC_CITIES,
        ERROR_MESSAGES.TAXI_AUTO_CALC_CITIES,
      );
    });

    it('rejects cities with identical km markers (400)', async () => {
      prisma.cityFindMany.mockResolvedValue([
        { id: 'a', name: 'A', distanceKm: 100, isActive: true },
        { id: 'b', name: 'B', distanceKm: 100, isActive: true },
      ]);
      await expectDomainError(
        service.autoCalc({ price: 100 }),
        ERROR_CODES.TAXI_AUTO_CALC_EXTREME,
        ERROR_MESSAGES.TAXI_AUTO_CALC_EXTREME,
      );
    });

    it('rejects an invalid entered price (400)', async () => {
      await expectDomainError(
        service.autoCalc({ price: -5 }),
        ERROR_CODES.TAXI_PRICE_NON_NEGATIVE,
        ERROR_MESSAGES.TAXI_PRICE_NON_NEGATIVE,
      );
      await expectDomainError(
        service.autoCalc({ price: 1.2 }),
        ERROR_CODES.TAXI_PRICE_NON_NEGATIVE,
        ERROR_MESSAGES.TAXI_PRICE_NON_NEGATIVE,
      );
    });
  });
});
