import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { TaxiDynamicOptionsService } from './taxi-dynamic-options.service.js';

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
  const optionFindUnique = vi.fn();
  const optionFindMany = vi.fn().mockResolvedValue([]);
  const optionCreate = vi.fn();
  const optionUpdate = vi.fn();
  const optionDelete = vi.fn();

  const stepFindUnique = vi.fn();

  return {
    instance: {
      taxiDynamicOption: {
        findUnique: optionFindUnique,
        findMany: optionFindMany,
        create: optionCreate,
        update: optionUpdate,
        delete: optionDelete,
      },
      taxiDynamicStep: {
        findUnique: stepFindUnique,
      },
    } as any,
    optionFindUnique,
    optionFindMany,
    optionCreate,
    optionUpdate,
    optionDelete,
    stepFindUnique,
  };
};

describe('TaxiDynamicOptionsService', () => {
  let prisma: ReturnType<typeof makePrismaMock>;
  let service: TaxiDynamicOptionsService;

  beforeEach(() => {
    vi.clearAllMocks();
    prisma = makePrismaMock();
    service = new TaxiDynamicOptionsService(prisma.instance);
  });

  it('creates an option under the step with defaults', async () => {
    prisma.stepFindUnique.mockResolvedValue({
      id: 'step-1',
      title: 'Выбор цвета машины',
      systemKey: null,
    });
    prisma.optionCreate.mockResolvedValue({ id: 'opt-1', label: 'чёрный' });

    await service.createForStep('step-1', { label: '  чёрный  ' });

    expect(prisma.optionCreate).toHaveBeenCalledWith({
      data: {
        stepId: 'step-1',
        label: 'чёрный',
        isActive: true,
        sortOrder: 0,
        value: null,
      },
    });
  });

  it('requires a positive value on a system PAX step option', async () => {
    prisma.stepFindUnique.mockResolvedValue({
      id: 'step-1',
      title: 'Количество человек',
      systemKey: 'PAX',
    });
    prisma.optionCreate.mockResolvedValue({ id: 'opt-1', value: 3 });

    await service.createForStep('step-1', { label: '3', value: 3 });

    expect(prisma.optionCreate).toHaveBeenCalledWith({
      data: {
        stepId: 'step-1',
        label: '3',
        isActive: true,
        sortOrder: 0,
        value: 3,
      },
    });

    for (const bad of [undefined, null, 0, -1, 2.5]) {
      await expectDomainError(
        service.createForStep('step-1', { label: 'x', value: bad as never }),
        ERROR_CODES.VALIDATION_POSITIVE_INT,
        ERROR_MESSAGES.VALIDATION_POSITIVE_INT('value'),
      );
    }
    expect(prisma.optionCreate).toHaveBeenCalledTimes(1);
  });

  it('ignores the value on regular steps', async () => {
    prisma.stepFindUnique.mockResolvedValue({
      id: 'step-1',
      title: 'Выбор цвета машины',
      systemKey: null,
    });

    await service.createForStep('step-1', { label: 'x', value: 5 as never });

    expect(prisma.optionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ value: null }),
    });
  });

  it('throws 404 for an unknown parent step', async () => {
    prisma.stepFindUnique.mockResolvedValue(null);
    await expectDomainError(
      service.createForStep('ghost', { label: 'x' }),
      ERROR_CODES.COMMON_NOT_FOUND,
      ERROR_MESSAGES.COMMON_NOT_FOUND('Dynamic step'),
    );
    expect(prisma.optionCreate).not.toHaveBeenCalled();
  });

  it('rejects an empty label with 400', async () => {
    prisma.stepFindUnique.mockResolvedValue({
      id: 'step-1',
      systemKey: null,
    });
    await expectDomainError(
      service.createForStep('step-1', { label: '  ' }),
      ERROR_CODES.VALIDATION_NON_EMPTY_STRING,
      ERROR_MESSAGES.VALIDATION_NON_EMPTY_STRING('label'),
    );
  });

  it('lists options of one step ordered for the wizard buttons', async () => {
    prisma.stepFindUnique.mockResolvedValue({ id: 'step-1', systemKey: null });
    prisma.optionFindMany.mockResolvedValue([{ id: 'opt-1', label: 'чёрный' }]);

    expect(await service.listByStep('step-1')).toEqual({
      options: [{ id: 'opt-1', label: 'чёрный' }],
    });
    expect(prisma.optionFindMany).toHaveBeenCalledWith({
      where: { stepId: 'step-1' },
      orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
    });
  });

  it('throws 404 in listByStep for an unknown step', async () => {
    prisma.stepFindUnique.mockResolvedValue(null);
    await expectDomainError(
      service.listByStep('ghost'),
      ERROR_CODES.COMMON_NOT_FOUND,
      ERROR_MESSAGES.COMMON_NOT_FOUND('Dynamic step'),
    );
  });

  it('updates the label of an option (PAX value rule on update)', async () => {
    prisma.optionFindUnique.mockResolvedValue({
      id: 'opt-1',
      stepId: 'step-1',
    });
    prisma.stepFindUnique.mockResolvedValue({
      id: 'step-1',
      systemKey: 'PAX',
    });
    prisma.optionUpdate.mockResolvedValue({ id: 'opt-1', value: 5 });

    await service.update('opt-1', { value: 5 });

    expect(prisma.optionUpdate).toHaveBeenCalledWith({
      where: { id: 'opt-1' },
      data: { value: 5 },
    });
  });

  it('ignores the value update on regular steps', async () => {
    prisma.optionFindUnique.mockResolvedValue({
      id: 'opt-1',
      stepId: 'step-1',
    });
    prisma.stepFindUnique.mockResolvedValue({
      id: 'step-1',
      systemKey: null,
    });

    await service.update('opt-1', { value: 5 as never });

    expect(prisma.optionUpdate).toHaveBeenCalledWith({
      where: { id: 'opt-1' },
      data: {},
    });
  });

  it('throws 404 for an unknown option on update', async () => {
    prisma.optionFindUnique.mockResolvedValue(null);
    await expectDomainError(
      service.update('nope', { label: 'x' }),
      ERROR_CODES.COMMON_NOT_FOUND,
      ERROR_MESSAGES.COMMON_NOT_FOUND('Dynamic option'),
    );
  });

  it('deletes an option', async () => {
    prisma.optionFindUnique.mockResolvedValue({
      id: 'opt-1',
      stepId: 'step-1',
    });

    await service.remove('opt-1');

    expect(prisma.optionDelete).toHaveBeenCalledWith({
      where: { id: 'opt-1' },
    });
  });
});
