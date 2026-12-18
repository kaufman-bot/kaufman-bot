import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaxiDynamicStepsService } from './taxi-dynamic-steps.service.js';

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
      carAttribute: 'color',
      isActive: true,
      sortOrder: 30,
      options: [],
    });

    const result = await service.create({
      title: '  Выбор цвета машины  ',
      carAttribute: 'color',
      sortOrder: 30,
    });

    expect(result.title).toBe('Выбор цвета машины');
    expect(prisma.stepCreate).toHaveBeenCalledWith({
      data: {
        title: 'Выбор цвета машины',
        carAttribute: 'color',
        isActive: true,
        sortOrder: 30,
      },
      include: expect.anything(),
    });
  });

  it('rejects an empty title with 400', async () => {
    await expect(service.create({ title: '   ' })).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.stepCreate).not.toHaveBeenCalled();
  });

  it('rejects a carAttribute outside {null, color} with 400', async () => {
    for (const bad of ['seats', 'plate', '']) {
      await expect(
        service.create({ title: 'X', carAttribute: bad as never }),
      ).rejects.toThrow(BadRequestException);
    }
    expect(prisma.stepCreate).not.toHaveBeenCalled();
  });

  it('accepts an explicit null carAttribute (no binding)', async () => {
    prisma.stepCreate.mockResolvedValue({ id: 'step-2', title: 'X' });

    await service.create({ title: 'X', carAttribute: null });

    expect(prisma.stepCreate).toHaveBeenCalledWith({
      data: {
        title: 'X',
        carAttribute: null,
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
    await expect(service.update('nope', { isActive: false })).rejects.toThrow(
      NotFoundException,
    );
  });

  it('blocks deleting a system step with 409', async () => {
    prisma.stepFindUnique.mockResolvedValue({
      id: 'step-1',
      title: 'Время выезда',
      systemKey: 'SLOT',
    });

    await expect(service.remove('step-1')).rejects.toThrow(ConflictException);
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
