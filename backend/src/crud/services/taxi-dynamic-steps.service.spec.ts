import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { TaxiDynamicStepsService } from './taxi-dynamic-steps.service.js';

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
  const stepFindUnique = vi.fn();
  const stepFindMany = vi.fn().mockResolvedValue([]);
  const stepCreate = vi.fn();
  const stepUpdate = vi.fn();
  const stepDelete = vi.fn();

  return {
    instance: {
      taxiDynamicStep: {
        findUnique: stepFindUnique,
        findMany: stepFindMany,
        create: stepCreate,
        update: stepUpdate,
        delete: stepDelete,
      },
    } as any,
    stepFindUnique,
    stepFindMany,
    stepCreate,
    stepUpdate,
    stepDelete,
  };
};

describe('TaxiDynamicStepsService', () => {
  let prisma: ReturnType<typeof makePrismaMock>;
  let service: TaxiDynamicStepsService;

  beforeEach(() => {
    vi.clearAllMocks();
    prisma = makePrismaMock();
    service = new TaxiDynamicStepsService(prisma.instance);
  });

  it('creates a step trimming the title and applying defaults', async () => {
    prisma.stepCreate.mockResolvedValue({
      id: 'step-1',
      title: 'Выбор цвета машины',
      affectsCarMatching: true,
      isActive: true,
      sortOrder: 30,
      options: [],
    });

    const result = await service.create({
      title: '  Выбор цвета машины  ',
      affectsCarMatching: true,
      sortOrder: 30,
    });

    expect(result.title).toBe('Выбор цвета машины');
    expect(prisma.stepCreate).toHaveBeenCalledWith({
      data: {
        title: 'Выбор цвета машины',
        affectsCarMatching: true,
        isActive: true,
        sortOrder: 30,
      },
      include: expect.anything(),
    });
  });

  it('rejects an empty title with 400', async () => {
    await expectDomainError(
      service.create({ title: '   ' }),
      ERROR_CODES.VALIDATION_NON_EMPTY_STRING,
      ERROR_MESSAGES.VALIDATION_NON_EMPTY_STRING('title'),
    );
    expect(prisma.stepCreate).not.toHaveBeenCalled();
  });

  it('rejects a non-boolean affectsCarMatching with 400', async () => {
    for (const bad of ['color', 'true', 1]) {
      await expectDomainError(
        service.create({ title: 'X', affectsCarMatching: bad as never }),
        ERROR_CODES.VALIDATION_BOOLEAN,
        ERROR_MESSAGES.VALIDATION_BOOLEAN('affectsCarMatching'),
      );
    }
    expect(prisma.stepCreate).not.toHaveBeenCalled();
  });

  it('defaults affectsCarMatching to false (no filter)', async () => {
    prisma.stepCreate.mockResolvedValue({ id: 'step-2', title: 'X' });

    await service.create({ title: 'X' });

    expect(prisma.stepCreate).toHaveBeenCalledWith({
      data: {
        title: 'X',
        affectsCarMatching: false,
        isActive: true,
        sortOrder: 0,
      },
      include: expect.anything(),
    });
  });

  it('lists steps ordered by sortOrder shaped as the List DTO', async () => {
    prisma.stepFindMany.mockResolvedValue([
      { id: 'step-1', title: 'Время выезда', options: [] },
    ]);

    expect(await service.list()).toEqual({
      steps: [{ id: 'step-1', title: 'Время выезда', options: [] }],
    });
    expect(prisma.stepFindMany).toHaveBeenCalledWith({
      orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }],
      include: expect.anything(),
    });
  });

  it('updates only the provided fields', async () => {
    prisma.stepFindUnique.mockResolvedValue({ id: 'step-1', title: 'X' });
    prisma.stepUpdate.mockResolvedValue({ id: 'step-1', isActive: false });

    await service.update('step-1', { isActive: false });

    expect(prisma.stepUpdate).toHaveBeenCalledWith({
      where: { id: 'step-1' },
      data: { isActive: false },
      include: expect.anything(),
    });
  });

  it('throws 404 for an unknown step', async () => {
    prisma.stepFindUnique.mockResolvedValue(null);
    await expectDomainError(
      service.update('nope', { isActive: false }),
      ERROR_CODES.COMMON_NOT_FOUND,
      ERROR_MESSAGES.COMMON_NOT_FOUND('Dynamic step'),
    );
  });

  it('blocks deleting a system step with 409', async () => {
    prisma.stepFindUnique.mockResolvedValue({
      id: 'step-1',
      title: 'Время выезда',
      systemKey: 'SLOT',
    });

    await expectDomainError(
      service.remove('step-1'),
      ERROR_CODES.TAXI_STEP_SYSTEM,
      ERROR_MESSAGES.TAXI_STEP_SYSTEM('Время выезда'),
    );
    expect(prisma.stepDelete).not.toHaveBeenCalled();
  });

  it('deletes a generic step', async () => {
    prisma.stepFindUnique.mockResolvedValue({
      id: 'step-1',
      title: 'Выбор цвета машины',
      systemKey: null,
    });

    await service.remove('step-1');

    expect(prisma.stepDelete).toHaveBeenCalledWith({ where: { id: 'step-1' } });
  });
});
