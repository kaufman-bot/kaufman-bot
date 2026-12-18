import { ConflictError, NotFoundError } from '../errors/app-error.js';
import { ERROR_CODES } from '../errors/error-codes.js';
import { ERROR_MESSAGES } from '../errors/error-messages.js';
import { parseOrThrow } from '../errors/zod-parse.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { booleanSchema } from '../schemas/boolean.schema.js';
import { hhMmSchema } from '../schemas/hh-mm.schema.js';
import {
  nonEmptyStringErrorCode,
  nonEmptyStringSchema,
} from '../schemas/non-empty-string.schema.js';
import { nonNegativeIntSchema } from '../schemas/non-negative-int.schema.js';
import { positiveIntSchema } from '../schemas/positive-int.schema.js';

/**
 * Minimal storage contract behind the generic CRUD flow (design D3). The
 * Prisma model delegates satisfy it structurally; a concrete service binds
 * its model with a single cast (`prisma.taxiCity as unknown as
 * CrudDelegate<TaxiCity>`).
 */
export interface CrudDelegate<Row extends { id: string }> {
  findUnique(args: {
    where: Record<string, unknown>;
    include?: unknown;
  }): Promise<Row | null>;
  findMany(args: { orderBy?: unknown; include?: unknown }): Promise<Row[]>;
  create(args: {
    data: Record<string, unknown>;
    include?: unknown;
  }): Promise<Row>;
  update(args: {
    where: { id: string };
    data: Record<string, unknown>;
    include?: unknown;
  }): Promise<Row>;
  delete(args: { where: { id: string } }): Promise<unknown>;
}

/* --------------------------- shared value validators --------------------------- */

/**
 * Trims and requires a non-empty string; `maxLength` caps the length when
 * given (dictionary names use 100, license plates are uncapped). Throws a
 * domain ValidationError (400) with the schema's verbatim message.
 */
export function requireNonEmptyString(
  value: unknown,
  field: string,
  maxLength?: number,
): string {
  return parseOrThrow(
    nonEmptyStringSchema(field, maxLength),
    value,
    nonEmptyStringErrorCode(field, maxLength),
  );
}

export function requireNonNegativeInt(value: unknown, field: string): number {
  return parseOrThrow(
    nonNegativeIntSchema(field),
    value,
    ERROR_CODES.VALIDATION_NON_NEGATIVE_INT,
  );
}

export function requirePositiveInt(value: unknown, field: string): number {
  return parseOrThrow(
    positiveIntSchema(field),
    value,
    ERROR_CODES.VALIDATION_POSITIVE_INT,
  );
}

export function requireHhMm(value: unknown): string {
  return parseOrThrow(hhMmSchema, value, ERROR_CODES.VALIDATION_HH_MM);
}

export function requireBoolean(value: unknown, field: string): boolean {
  return parseOrThrow(
    booleanSchema(field),
    value,
    ERROR_CODES.VALIDATION_BOOLEAN,
  );
}

/* ---------------------------- shared lookup checks ---------------------------- */

/** 404 domain error unless the delegate holds a row with this id. */
export async function requireExisting<Row extends { id: string }>(
  delegate: CrudDelegate<Row>,
  id: string,
  label: string,
  include?: unknown,
): Promise<Row> {
  const row = await delegate.findUnique({ where: { id }, include });
  if (!row) {
    throw new NotFoundError(
      ERROR_CODES.COMMON_NOT_FOUND,
      ERROR_MESSAGES.COMMON_NOT_FOUND(label),
    );
  }
  return row;
}

/** 409 domain error when another row (different id) holds the unique key. */
export async function ensureUnique<Row extends { id: string }>(
  delegate: CrudDelegate<Row>,
  where: Record<string, unknown>,
  code: string,
  message: string,
  excludeId?: string,
): Promise<void> {
  const existing = await delegate.findUnique({ where });
  if (existing && existing.id !== excludeId) {
    throw new ConflictError(code, message);
  }
}

/**
 * Abstract base of the generic CRUD stack (design D3; generic-crud spec):
 * the full list/create/update/remove flow over a storage delegate with the
 * entity-specific parts pushed into hooks. A concrete service binds the
 * delegate, labels the resource and implements the hooks — the shared
 * require*-helpers live here so entity services never rewrite them. When an
 * operation does not fit the flow (cascading deletes, composite keys), the
 * service overrides that operation entirely (escape-hatch) or reuses the
 * shared helpers outside the flow (nested cars).
 */
export abstract class CrudService<
  Row extends { id: string },
  ListDto,
  CreateDto,
  UpdateDto,
> {
  constructor(protected readonly prisma: PrismaService) {}

  /** Storage delegate of the model behind this resource. */
  protected abstract readonly delegate: CrudDelegate<Row>;

  /** Singular label for "not found" errors, e.g. `City`. */
  protected abstract readonly label: string;

  /** Stable ordering of `list()` results. */
  protected abstract readonly listOrder: readonly unknown[];

  /**
   * Prisma `include` applied to reads and writes so list/create/update
   * answers and the delete hook see the same shape (drivers need their
   * cars). `undefined` keeps plain rows.
   */
  protected readonly rowInclude?: unknown;

  /** Hook: validate + normalize the create body into storage data. */
  protected abstract validateCreate(
    dto: CreateDto,
  ): Record<string, unknown> | Promise<Record<string, unknown>>;

  /** Hook: validate + normalize the update body into storage data. */
  protected abstract validateUpdate(
    id: string,
    dto: UpdateDto,
  ): Record<string, unknown> | Promise<Record<string, unknown>>;

  /** Hook: shape the list rows into the List DTO. */
  protected abstract mapToDto(rows: Row[]): ListDto;

  /**
   * Hook: veto deletion of a loaded row by throwing. Runs after the row is
   * known to exist and before the delete (generic-crud spec: a blocked
   * deletion answers 400 with a human-readable message and keeps the row).
   */
  protected async assertDeletable(_row: Row): Promise<void> {}

  async list(): Promise<ListDto> {
    return this.mapToDto(
      await this.delegate.findMany({
        orderBy: this.listOrder,
        include: this.rowInclude,
      }),
    );
  }

  async create(dto: CreateDto): Promise<Row> {
    const data = await this.validateCreate(dto);
    return this.delegate.create({ data, include: this.rowInclude });
  }

  async update(id: string, dto: UpdateDto): Promise<Row> {
    const data = await this.validateUpdate(id, dto);
    await this.requireExisting(id);
    return this.delegate.update({
      where: { id },
      data,
      include: this.rowInclude,
    });
  }

  async remove(id: string): Promise<void> {
    const row = await this.requireExisting(id);
    await this.assertDeletable(row);
    await this.delegate.delete({ where: { id } });
  }

  /** 404 domain error unless this resource holds the id (uses the row include). */
  protected requireExisting(id: string): Promise<Row> {
    return requireExisting(this.delegate, id, this.label, this.rowInclude);
  }

  /** 409 domain error when another row already holds the unique key. */
  protected ensureUnique(
    where: Record<string, unknown>,
    code: string,
    message: string,
    excludeId?: string,
  ): Promise<void> {
    return ensureUnique(this.delegate, where, code, message, excludeId);
  }
}
