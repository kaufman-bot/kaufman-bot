import { Injectable } from '@nestjs/common';
import { ValidationError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import type {
  TaxiDynamicOption,
  TaxiDynamicStep,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  CrudService,
  requireBoolean,
  requireExisting,
  requireNonEmptyString,
  requireNonNegativeInt,
  requirePositiveInt,
  type CrudDelegate,
} from '../crud.service.js';
import {
  CreateTaxiDynamicOptionRequestDto,
  TaxiDynamicOptionListDto,
  UpdateTaxiDynamicOptionRequestDto,
} from '../dto/taxi-dynamic-steps.dto.js';

/**
 * Options of dynamic wizard steps on the generic stack. Creation is
 * step-scoped (`POST /taxi/dynamic-steps/:id/options`): the parent id is a
 * path parameter, so `createForStep` reuses the shared helpers outside the
 * base create flow (the same escape hatch nested cars use) and the base
 * `create` hook rejects it defensively. An option of the system PAX step
 * must carry a positive `value` — the passenger count the car assignment
 * matches against; on regular steps `value` is ignored and stays null.
 */
@Injectable()
export class TaxiDynamicOptionsService extends CrudService<
  TaxiDynamicOption,
  TaxiDynamicOptionListDto,
  CreateTaxiDynamicOptionRequestDto,
  UpdateTaxiDynamicOptionRequestDto
> {
  protected readonly delegate: CrudDelegate<TaxiDynamicOption>;

  protected readonly label = 'Dynamic option';

  protected readonly listOrder = [
    { sortOrder: 'asc' },
    { label: 'asc' },
  ] as const;

  constructor(prisma: PrismaService) {
    super(prisma);
    this.delegate =
      prisma.taxiDynamicOption as unknown as CrudDelegate<TaxiDynamicOption>;
  }

  protected mapToDto(rows: TaxiDynamicOption[]): TaxiDynamicOptionListDto {
    return { options: rows };
  }

  /** List of one step's options (404 unless the step exists). */
  async listByStep(stepId: string): Promise<TaxiDynamicOptionListDto> {
    await this.requireStep(stepId);
    return this.mapToDto(
      await this.prisma.taxiDynamicOption.findMany({
        where: { stepId },
        orderBy: [...this.listOrder],
      }),
    );
  }

  /** Creates an option under the given step (parent 404-checked first). */
  async createForStep(
    stepId: string,
    dto: CreateTaxiDynamicOptionRequestDto,
  ): Promise<TaxiDynamicOption> {
    const step = await this.requireStep(stepId);
    const data: Record<string, unknown> = {
      stepId,
      label: requireNonEmptyString(dto.label, 'label', 100),
      isActive: dto.isActive ?? true,
      sortOrder: requireNonNegativeInt(dto.sortOrder ?? 0, 'sortOrder'),
      value: this.requireOptionValue(step, dto.value),
    };
    return this.delegate.create({ data });
  }

  protected async validateUpdate(
    id: string,
    dto: UpdateTaxiDynamicOptionRequestDto,
  ): Promise<Record<string, unknown>> {
    const option = await this.requireExisting(id);
    const step = await this.requireStep(option.stepId);
    const data: Record<string, unknown> = {};
    if (dto.label !== undefined) {
      data.label = requireNonEmptyString(dto.label, 'label', 100);
    }
    if (dto.isActive !== undefined) {
      data.isActive = requireBoolean(dto.isActive, 'isActive');
    }
    if (dto.sortOrder !== undefined) {
      data.sortOrder = requireNonNegativeInt(dto.sortOrder, 'sortOrder');
    }
    if (dto.value !== undefined && step.systemKey === 'PAX') {
      data.value = requirePositiveInt(dto.value, 'value');
    }
    return data;
  }

  /**
   * Options are step-scoped: creation goes through `createForStep` with the
   * parent id from the path. The base flow has no parent id, so it is
   * rejected defensively (no endpoint routes to it).
   */
  protected validateCreate(_dto: CreateTaxiDynamicOptionRequestDto): never {
    throw new ValidationError(
      ERROR_CODES.TAXI_OPTIONS_REQUIRE_STEP,
      ERROR_MESSAGES.TAXI_OPTIONS_REQUIRE_STEP,
    );
  }

  /** 404 unless the step exists; returns it for the system-key checks. */
  private requireStep(stepId: string): Promise<TaxiDynamicStep> {
    return requireExisting(
      this.prisma.taxiDynamicStep as unknown as CrudDelegate<TaxiDynamicStep>,
      stepId,
      'Dynamic step',
    );
  }

  /**
   * Machine value of an option: required positive int on the system PAX
   * step, null everywhere else (the field is ignored on regular steps).
   */
  private requireOptionValue(
    step: TaxiDynamicStep,
    value: number | null | undefined,
  ): number | null {
    if (step.systemKey !== 'PAX') {
      return null;
    }
    return requirePositiveInt(value, 'value');
  }
}
