import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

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
 * given (dictionary names use 100, license plates are uncapped).
 */
export function requireNonEmptyString(
  value: unknown,
  field: string,
  maxLength?: number,
): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new BadRequestException(`${field} must be a non-empty string`);
  }
  const text = value.trim();
  if (maxLength !== undefined && text.length > maxLength) {
    throw new BadRequestException(
      `${field} must be at most ${maxLength} characters`,
    );
  }
  return text;
}

export function requireNonNegativeInt(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new BadRequestException(`${field} must be a non-negative integer`);
  }
  return value;
}

export function requirePositiveInt(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new BadRequestException(`${field} must be a positive integer`);
  }
  return value;
}

export function requireHhMm(value: unknown): string {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new BadRequestException(
      'time must be in HH:MM format (00:00..23:59)',
    );
  }
  return value;
}

export function requireBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new BadRequestException(`${field} must be a boolean`);
  }
  return value;
}

/* ---------------------------- shared lookup checks ---------------------------- */

/** 404 unless the delegate holds a row with this id. */
export async function requireExisting<Row extends { id: string }>(
  delegate: CrudDelegate<Row>,
  id: string,
  label: string,
  include?: unknown,
): Promise<Row> {
  const row = await delegate.findUnique({ where: { id }, include });
  if (!row) {
    throw new NotFoundException(`${label} not found`);
  }
  return row;
}

/** 409 when another row (different id) already holds the unique key. */
export async function ensureUnique<Row extends { id: string }>(
  delegate: CrudDelegate<Row>,
  where: Record<string, unknown>,
  message: string,
  excludeId?: string,
): Promise<void> {
  const existing = await delegate.findUnique({ where });
  if (existing && existing.id !== excludeId) {
    throw new ConflictException(message);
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

  /** 404 unless this resource holds the id (uses the row include). */
  protected requireExisting(id: string): Promise<Row> {
    return requireExisting(this.delegate, id, this.label, this.rowInclude);
  }

  /** 409 when another row already holds the unique key. */
  protected ensureUnique(
    where: Record<string, unknown>,
    message: string,
    excludeId?: string,
  ): Promise<void> {
    return ensureUnique(this.delegate, where, message, excludeId);
  }
}
