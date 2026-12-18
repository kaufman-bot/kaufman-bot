import { describe, expect, it, vi } from 'vitest';
import { AppError, ValidationError } from '../errors/app-error.js';
import { ERROR_CODES } from '../errors/error-codes.js';
import { ERROR_MESSAGES } from '../errors/error-messages.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CrudController } from './crud.controller.js';
import {
  CrudService,
  ensureUnique,
  requireExisting,
  requireHhMm,
  requireNonEmptyString,
  requireNonNegativeInt,
  requirePositiveInt,
  type CrudDelegate,
} from './crud.service.js';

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

/** Runs a sync helper through a promise so the shared assert applies. */
const expectSyncError = (
  run: () => unknown,
  code: string,
  message: string,
): Promise<void> =>
  expectDomainError(Promise.resolve().then(run), code, message);

interface Row extends Record<string, unknown> {
  id: string;
  name: string;
  locked?: boolean;
}

type FakeRow = Row & { id: string };

const makeDelegate = () => {
  const rows = new Map<string, FakeRow>();
  const delegate: CrudDelegate<Row> = {
    findUnique: vi.fn(
      async ({ where }: { where: Record<string, unknown> }) =>
        [...rows.values()].find((row) =>
          Object.entries(where).every(
            ([key, value]) => (row as Record<string, unknown>)[key] === value,
          ),
        ) ?? null,
    ),
    findMany: vi.fn(async () => [...rows.values()]),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: `row-${rows.size + 1}`, ...data } as FakeRow;
      rows.set(row.id, row);
      return row;
    }),
    update: vi.fn(
      async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        const row = rows.get(where.id) as FakeRow;
        Object.assign(row, data);
        return row;
      },
    ),
    delete: vi.fn(async ({ where }: { where: { id: string } }) => {
      const row = rows.get(where.id) as FakeRow | undefined;
      rows.delete(where.id);
      return row;
    }),
  };
  return { rows, delegate };
};

class WidgetsService extends CrudService<
  Row,
  { items: Row[] },
  { name: string },
  { name?: string }
> {
  protected readonly delegate: CrudDelegate<Row>;

  protected readonly label = 'Widget';

  protected readonly listOrder = [{ name: 'asc' }] as const;

  constructor(delegate: CrudDelegate<Row>) {
    super({} as unknown as PrismaService);
    this.delegate = delegate;
  }

  protected mapToDto(rows: Row[]): { items: Row[] } {
    return { items: rows };
  }

  protected validateCreate(dto: { name: string }): Record<string, unknown> {
    const name = requireNonEmptyString(dto.name, 'name', 100);
    return { name };
  }

  protected validateUpdate(
    _id: string,
    dto: { name?: string },
  ): Record<string, unknown> {
    return { name: dto.name };
  }
}

class GuardedWidgetsService extends WidgetsService {
  protected override async assertDeletable(row: Row): Promise<void> {
    if (row.locked === true) {
      throw new ValidationError(
        'WIDGET_REFERENCED',
        'Widget is referenced by an active flow and cannot be deleted',
      );
    }
  }
}

class WidgetsController extends CrudController<
  { items: Row[] },
  { name: string },
  { name?: string }
> {
  constructor(protected readonly crud: WidgetsService) {
    super();
  }
}

describe('CrudService flow', () => {
  it('create validates values (400) before touching storage', async () => {
    const { delegate } = makeDelegate();
    const service = new WidgetsService(delegate);
    await expectDomainError(
      service.create({ name: '' }),
      ERROR_CODES.VALIDATION_NON_EMPTY_STRING,
      ERROR_MESSAGES.VALIDATION_NON_EMPTY_STRING('name'),
    );
    await expectDomainError(
      service.create({ name: '   ' }),
      ERROR_CODES.VALIDATION_NON_EMPTY_STRING,
      ERROR_MESSAGES.VALIDATION_NON_EMPTY_STRING('name'),
    );
    expect(delegate.create).not.toHaveBeenCalled();
  });

  it('create passes the normalized hook data to the delegate', async () => {
    const { delegate, rows } = makeDelegate();
    const service = new WidgetsService(delegate);
    const row = await service.create({ name: '  Widget  ' });
    expect(row.name).toBe('Widget');
    expect(delegate.create).toHaveBeenCalledWith({
      data: { name: 'Widget' },
      include: undefined,
    });
    expect(rows.size).toBe(1);
  });

  it('update answers 404 with the labeled message for an unknown id', async () => {
    const { delegate } = makeDelegate();
    const service = new WidgetsService(delegate);
    await expectDomainError(
      service.update('ghost', { name: 'X' }),
      ERROR_CODES.COMMON_NOT_FOUND,
      ERROR_MESSAGES.COMMON_NOT_FOUND('Widget'),
    );
    expect(delegate.update).not.toHaveBeenCalled();
  });

  it('remove answers 404 for an unknown id', async () => {
    const { delegate } = makeDelegate();
    const service = new WidgetsService(delegate);
    await expectDomainError(
      service.remove('ghost'),
      ERROR_CODES.COMMON_NOT_FOUND,
      ERROR_MESSAGES.COMMON_NOT_FOUND('Widget'),
    );
    expect(delegate.delete).not.toHaveBeenCalled();
  });

  it('update validates, checks existence, then writes', async () => {
    const { delegate, rows } = makeDelegate();
    const service = new WidgetsService(delegate);
    const created = await service.create({ name: 'A' });
    const updated = await service.update(created.id, { name: 'B' });
    expect(updated.name).toBe('B');
    expect(delegate.update).toHaveBeenCalledWith({
      where: { id: created.id },
      data: { name: 'B' },
      include: undefined,
    });
    expect(rows.get(created.id)?.name).toBe('B');
  });

  it('list wraps rows through the mapToDto hook', async () => {
    const { delegate } = makeDelegate();
    const service = new WidgetsService(delegate);
    await service.create({ name: 'A' });
    await service.create({ name: 'B' });
    expect(await service.list()).toEqual({
      items: expect.arrayContaining([
        expect.objectContaining({ name: 'A' }),
        expect.objectContaining({ name: 'B' }),
      ]),
    });
    expect(delegate.findMany).toHaveBeenCalledWith({
      orderBy: [{ name: 'asc' }],
      include: undefined,
    });
  });

  it('assertDeletable blocks deletion with a message and keeps the row', async () => {
    const { delegate, rows } = makeDelegate();
    const service = new GuardedWidgetsService(delegate);
    const row = await service.create({ name: 'busy' });
    rows.get(row.id)!.locked = true;

    await expect(service.remove(row.id)).rejects.toThrow(
      'Widget is referenced by an active flow and cannot be deleted',
    );
    expect(delegate.delete).not.toHaveBeenCalled();
    expect(rows.has(row.id)).toBe(true);
  });

  it('assertDeletable passes through for a free row', async () => {
    const { delegate, rows } = makeDelegate();
    const service = new GuardedWidgetsService(delegate);
    const row = await service.create({ name: 'free' });
    await service.remove(row.id);
    expect(delegate.delete).toHaveBeenCalledWith({ where: { id: row.id } });
    expect(rows.has(row.id)).toBe(false);
  });
});

describe('CrudController delegate handlers', () => {
  it('delegates list/create/update/remove to the bound flow', async () => {
    const { delegate, rows } = makeDelegate();
    const controller = new WidgetsController(new WidgetsService(delegate));

    await controller.create({ name: 'A' });
    const created = await controller.create({ name: 'B' });
    expect((created as Row).name).toBe('B');

    await controller.update((created as Row).id, { name: 'C' });
    expect(rows.get((created as Row).id)?.name).toBe('C');

    const list = await controller.list();
    expect(list.items).toHaveLength(2);

    await controller.remove((created as Row).id);
    expect(rows.size).toBe(1);
  });
});

describe('shared stack helpers', () => {
  it('requireNonEmptyString trims and enforces the length cap', async () => {
    expect(requireNonEmptyString('  x  ', 'name', 100)).toBe('x');
    await expectSyncError(
      () => requireNonEmptyString('', 'name', 100),
      ERROR_CODES.VALIDATION_NON_EMPTY_STRING,
      ERROR_MESSAGES.VALIDATION_NON_EMPTY_STRING('name'),
    );
    await expectSyncError(
      () => requireNonEmptyString('y'.repeat(101), 'name', 100),
      ERROR_CODES.VALIDATION_MAX_LENGTH,
      ERROR_MESSAGES.VALIDATION_MAX_LENGTH('name', 100),
    );
    expect(requireNonEmptyString('y'.repeat(101), 'plate')).toHaveLength(101);
  });

  it('requireNonNegativeInt, requirePositiveInt and requireHhMm answer 400', async () => {
    expect(requireNonNegativeInt(0, 'n')).toBe(0);
    await expectSyncError(
      () => requireNonNegativeInt(-1, 'n'),
      ERROR_CODES.VALIDATION_NON_NEGATIVE_INT,
      ERROR_MESSAGES.VALIDATION_NON_NEGATIVE_INT('n'),
    );
    await expectSyncError(
      () => requireNonNegativeInt(1.5, 'n'),
      ERROR_CODES.VALIDATION_NON_NEGATIVE_INT,
      ERROR_MESSAGES.VALIDATION_NON_NEGATIVE_INT('n'),
    );
    expect(requirePositiveInt(1, 'n')).toBe(1);
    await expectSyncError(
      () => requirePositiveInt(0, 'n'),
      ERROR_CODES.VALIDATION_POSITIVE_INT,
      ERROR_MESSAGES.VALIDATION_POSITIVE_INT('n'),
    );
    expect(requireHhMm('09:30')).toBe('09:30');
    await expectSyncError(
      () => requireHhMm('24:00'),
      ERROR_CODES.VALIDATION_HH_MM,
      ERROR_MESSAGES.VALIDATION_HH_MM,
    );
  });

  it('ensureUnique conflicts with another row but not with itself', async () => {
    const { delegate, rows } = makeDelegate();
    const existing = await delegate.create({ data: { name: 'A' } });
    await expectDomainError(
      ensureUnique(delegate, { name: 'A' }, 'TEST_CONFLICT', 'name taken'),
      'TEST_CONFLICT',
      'name taken',
    );
    await expect(
      ensureUnique(
        delegate,
        { name: 'A' },
        'TEST_CONFLICT',
        'name taken',
        existing.id,
      ),
    ).resolves.toBeUndefined();
    await expect(
      ensureUnique(delegate, { name: 'B' }, 'TEST_CONFLICT', 'name taken'),
    ).resolves.toBeUndefined();
    expect(rows.size).toBe(1);
  });

  it('requireExisting returns the row or 404s with the label', async () => {
    const { delegate } = makeDelegate();
    const created = await delegate.create({ data: { name: 'A' } });
    await expect(requireExisting(delegate, created.id, 'Widget')).resolves.toBe(
      created,
    );
    await expectDomainError(
      requireExisting(delegate, 'ghost', 'Widget'),
      ERROR_CODES.COMMON_NOT_FOUND,
      ERROR_MESSAGES.COMMON_NOT_FOUND('Widget'),
    );
  });
});
