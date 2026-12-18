import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { TaxiOrdersService } from './taxi-orders.service.js';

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
  const orderFindMany = vi.fn().mockResolvedValue([]);
  const orderFindUnique = vi.fn();
  const orderUpdate = vi.fn();

  return {
    instance: {
      taxiOrder: {
        findMany: orderFindMany,
        findUnique: orderFindUnique,
        update: orderUpdate,
      },
    } as any,
    orderFindMany,
    orderFindUnique,
    orderUpdate,
  };
};

const orderRow = (over: Partial<Record<string, unknown>> = {}) => ({
  id: 'ord-1',
  status: 'NEW',
  passengerCount: 2,
  fromCityName: 'Москва',
  toCityName: 'Санкт-Петербург',
  departureSlotLabel: '12:00',
  dynamicChoices: [
    {
      stepId: 'step-slot',
      stepTitle: 'Время выезда',
      optionId: 'slot-12',
      optionLabel: '12:00',
    },
  ],
  serviceSnapshot: [{ id: 'svc-1', name: 'Детское кресло', surcharge: 300 }],
  carSnapshot: {
    driverName: 'Иван Петров',
    model: 'Camry',
    plate: 'А123ВС77',
    color: 'чёрный',
  },
  priceBase: 4900,
  priceTotal: 5200,
  createdAt: new Date('2026-11-22T10:00:00Z'),
  confirmedAt: new Date('2026-11-22T10:01:00Z'),
  user: { id: 'user-1', email: 'user@example.com' },
  ...over,
});

describe('TaxiOrdersService', () => {
  let prisma: ReturnType<typeof makePrismaMock>;
  let service: TaxiOrdersService;

  beforeEach(() => {
    vi.clearAllMocks();
    prisma = makePrismaMock();
    service = new TaxiOrdersService(prisma.instance);
  });

  describe('list', () => {
    it('defaults to NEW+CONFIRMED, drafts excluded, newest first', async () => {
      prisma.orderFindMany.mockResolvedValue([orderRow()]);

      await service.list();

      expect(prisma.orderFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: { in: ['NEW', 'CONFIRMED'] } },
          orderBy: [{ createdAt: 'desc' }],
        }),
      );
    });

    it('maps snapshot JSON into the typed DTO with the passenger', async () => {
      prisma.orderFindMany.mockResolvedValue([orderRow()]);

      const { orders } = await service.list();

      expect(orders[0]).toEqual(
        expect.objectContaining({
          id: 'ord-1',
          status: 'NEW',
          passengerEmail: 'user@example.com',
          passengerId: 'user-1',
          fromCityName: 'Москва',
          toCityName: 'Санкт-Петербург',
          departureSlotLabel: '12:00',
          dynamicChoices: [
            expect.objectContaining({
              stepTitle: 'Время выезда',
              optionLabel: '12:00',
            }),
          ],
          passengerCount: 2,
          priceBase: 4900,
          priceTotal: 5200,
          carSnapshot: expect.objectContaining({ plate: 'А123ВС77' }),
          services: [
            expect.objectContaining({ name: 'Детское кресло', surcharge: 300 }),
          ],
        }),
      );
    });

    it('maps a missing or malformed dynamicChoices JSON to an empty list', async () => {
      prisma.orderFindMany.mockResolvedValue([
        orderRow({ dynamicChoices: null }),
      ]);

      const { orders } = await service.list();

      expect(orders[0].dynamicChoices).toEqual([]);
    });

    it('applies an explicit status filter and rejects unknown values', async () => {
      prisma.orderFindMany.mockResolvedValue([]);

      await service.list('COMPLETED');
      expect(prisma.orderFindMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ where: { status: { in: ['COMPLETED'] } } }),
      );

      await expectDomainError(
        service.list('DRAFT'),
        ERROR_CODES.TAXI_ORDER_STATUS_INVALID,
        ERROR_MESSAGES.TAXI_ORDER_STATUS_INVALID,
      );
      await expectDomainError(
        service.list('bogus'),
        ERROR_CODES.TAXI_ORDER_STATUS_INVALID,
        ERROR_MESSAGES.TAXI_ORDER_STATUS_INVALID,
      );
    });
  });

  describe('updateStatus', () => {
    it('patches the status of an existing submitted order', async () => {
      prisma.orderFindUnique.mockResolvedValue(orderRow({ id: 'ord-9' }));
      prisma.orderUpdate.mockResolvedValue(
        orderRow({ id: 'ord-9', status: 'CONFIRMED' }),
      );

      const dto = await service.updateStatus('ord-9', { status: 'CONFIRMED' });

      expect(dto.status).toBe('CONFIRMED');
      expect(prisma.orderUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'ord-9' },
          data: { status: 'CONFIRMED' },
        }),
      );
    });

    it('rejects unknown statuses and DRAFT with 400', async () => {
      await expectDomainError(
        service.updateStatus('ord-1', { status: 'DRAFT' }),
        ERROR_CODES.TAXI_ORDER_STATUS_INVALID,
        ERROR_MESSAGES.TAXI_ORDER_STATUS_INVALID,
      );
      await expectDomainError(
        service.updateStatus('ord-1', { status: 'WEIRD' }),
        ERROR_CODES.TAXI_ORDER_STATUS_INVALID,
        ERROR_MESSAGES.TAXI_ORDER_STATUS_INVALID,
      );
      expect(prisma.orderFindUnique).not.toHaveBeenCalled();
    });

    it('rejects an unknown order with 404 and a draft with 400', async () => {
      prisma.orderFindUnique.mockResolvedValue(null);
      await expectDomainError(
        service.updateStatus('ghost', { status: 'CONFIRMED' }),
        ERROR_CODES.TAXI_ORDER_NOT_FOUND,
        ERROR_MESSAGES.TAXI_ORDER_NOT_FOUND,
      );

      prisma.orderFindUnique.mockResolvedValue(orderRow({ status: 'DRAFT' }));
      await expectDomainError(
        service.updateStatus('ord-1', { status: 'CONFIRMED' }),
        ERROR_CODES.TAXI_WIZARD_FORBIDDEN,
        ERROR_MESSAGES.TAXI_WIZARD_FORBIDDEN,
      );
    });
  });
});
