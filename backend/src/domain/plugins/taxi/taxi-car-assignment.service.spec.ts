import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaxiCarAssignmentService } from './taxi-car-assignment.service.js';

const makePrismaMock = () => {
  const carFindMany = vi.fn().mockResolvedValue([]);
  const orderCount = vi.fn().mockResolvedValue(0);

  return {
    instance: {
      taxiCar: { findMany: carFindMany },
      taxiOrder: { count: orderCount },
    } as any,
    carFindMany,
    orderCount,
  };
};

describe('TaxiCarAssignmentService (design D11)', () => {
  let prisma: ReturnType<typeof makePrismaMock>;
  let service: TaxiCarAssignmentService;

  beforeEach(() => {
    vi.clearAllMocks();
    prisma = makePrismaMock();
    service = new TaxiCarAssignmentService(prisma.instance);
  });

  const car = (over: Partial<Record<string, unknown>>) => ({
    id: 'car-x',
    seats: 4,
    driver: { id: 'drv-1', isActive: true },
    features: [],
    ...over,
  });

  it('filters candidates by capacity, active flags and feature coverage', async () => {
    prisma.carFindMany.mockResolvedValue([car({})]);

    await service.findFreeCar(3, ['svc-a', 'svc-b']);

    expect(prisma.carFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          isActive: true,
          driver: { isActive: true },
          seats: { gte: 3 },
          AND: [
            { features: { some: { id: 'svc-a' } } },
            { features: { some: { id: 'svc-b' } } },
          ],
        }),
        orderBy: [{ seats: 'asc' }, { createdAt: 'asc' }],
      }),
    );
  });

  it('drops the capacity filter when no live passenger count is given', async () => {
    // The system PAX step is disabled or its chosen option is off (design D5).
    prisma.carFindMany.mockResolvedValue([]);

    await service.findFreeCar(null, ['svc-a']);

    const args = prisma.carFindMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(args.where.seats).toBeUndefined();
    expect(args.where.AND).toEqual([{ features: { some: { id: 'svc-a' } } }]);
  });

  it('filters by the requested body color (design D5)', async () => {
    prisma.carFindMany.mockResolvedValue([]);

    await service.findFreeCar(2, [], 'чёрный');

    const args = prisma.carFindMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(args.where.color).toBe('чёрный');
    expect(args.where.seats).toEqual({ gte: 2 });
  });

  it('omits the color filter when no color is requested', async () => {
    prisma.carFindMany.mockResolvedValue([]);

    await service.findFreeCar(2, [], null);

    const args = prisma.carFindMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(args.where.color).toBeUndefined();
  });

  it('skips busy cars and returns the first free candidate (best-fit order)', async () => {
    const smallFree = car({ id: 'car-small', seats: 2 });
    prisma.carFindMany.mockResolvedValueOnce([
      smallFree,
      car({ id: 'car-busy', seats: 4 }),
    ]);
    prisma.orderCount
      .mockResolvedValueOnce(0) // car-small free
      .mockResolvedValue(1); // car-busy busy (not reached)

    const picked = await service.findFreeCar(2, []);

    expect(picked?.id).toBe('car-small');
  });

  it('returns null when every candidate is busy', async () => {
    prisma.carFindMany.mockResolvedValue([
      car({ id: 'car-a' }),
      car({ id: 'car-b' }),
    ]);
    prisma.orderCount.mockResolvedValue(1);

    expect(await service.findFreeCar(2, [])).toBeNull();
  });

  it('returns null when there are no candidates at all', async () => {
    prisma.carFindMany.mockResolvedValue([]);
    expect(await service.findFreeCar(5, ['svc-a'])).toBeNull();
  });

  it('runs against the passed transaction client', async () => {
    const tx = {
      taxiCar: { findMany: vi.fn().mockResolvedValue([]) },
      taxiOrder: { count: vi.fn().mockResolvedValue(0) },
    };

    await service.findFreeCar(2, [], null, tx as never);

    expect(tx.taxiCar.findMany).toHaveBeenCalled();
    expect(prisma.carFindMany).not.toHaveBeenCalled();
  });
});
