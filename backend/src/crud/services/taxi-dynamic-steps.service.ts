import { Injectable } from '@nestjs/common';
import { ConflictError } from '../../errors/app-error.js';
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
  requireNonEmptyString,
  requireNonNegativeInt,
  type CrudDelegate,
} from '../crud.service.js';
import {
  CreateTaxiDynamicStepRequestDto,
  TaxiDynamicStepListDto,
  UpdateTaxiDynamicStepRequestDto,
} from '../dto/taxi-dynamic-steps.dto.js';

/**
 * Step row with the nested options included (ordered for the wizard). The
 * `systemKey` column is narrowed to the values this service writes: systemKey
 * ∈ {'SLOT', 'PAX', null} (`affectsCarMatching` is a plain boolean).
 */
export type TaxiDynamicStepWithOptions = Omit<TaxiDynamicStep, 'systemKey'> & {
  systemKey: 'SLOT' | 'PAX' | null;
  options: TaxiDynamicOption[];
};

/**
 * Dynamic wizard steps CRUD on the generic stack — the list rows carry their
 * options (the frontend count column and the wizard sequence render from
 * them). System steps (`systemKey`: SLOT/PAX) are protected from deletion
 * with 409 but stay editable (spec taxi-dynamic-steps, «Защита системных
 * шагов от удаления»).
 */
@Injectable()
export class TaxiDynamicStepsService extends CrudService<
  TaxiDynamicStepWithOptions,
  TaxiDynamicStepListDto,
  CreateTaxiDynamicStepRequestDto,
  UpdateTaxiDynamicStepRequestDto
> {
  protected readonly delegate: CrudDelegate<TaxiDynamicStepWithOptions>;

  protected readonly label = 'Dynamic step';

  protected readonly listOrder = [
    { sortOrder: 'asc' },
    { title: 'asc' },
  ] as const;

  /** Steps read with their options ordered for the wizard buttons. */
  protected override readonly rowInclude = {
    options: { orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }] },
  };

  constructor(prisma: PrismaService) {
    super(prisma);
    this.delegate =
      prisma.taxiDynamicStep as unknown as CrudDelegate<TaxiDynamicStepWithOptions>;
  }

  protected mapToDto(
    rows: TaxiDynamicStepWithOptions[],
  ): TaxiDynamicStepListDto {
    return { steps: rows };
  }

  protected async validateCreate(
    dto: CreateTaxiDynamicStepRequestDto,
  ): Promise<Record<string, unknown>> {
    return {
      title: requireNonEmptyString(dto.title, 'title', 100),
      affectsCarMatching: requireBoolean(
        dto.affectsCarMatching ?? false,
        'affectsCarMatching',
      ),
      isActive: dto.isActive ?? true,
      sortOrder: requireNonNegativeInt(dto.sortOrder ?? 0, 'sortOrder'),
    };
  }

  protected async validateUpdate(
    _id: string,
    dto: UpdateTaxiDynamicStepRequestDto,
  ): Promise<Record<string, unknown>> {
    const data: Record<string, unknown> = {};
    if (dto.title !== undefined) {
      data.title = requireNonEmptyString(dto.title, 'title', 100);
    }
    if (dto.affectsCarMatching !== undefined) {
      data.affectsCarMatching = requireBoolean(
        dto.affectsCarMatching,
        'affectsCarMatching',
      );
    }
    if (dto.isActive !== undefined) {
      data.isActive = requireBoolean(dto.isActive, 'isActive');
    }
    if (dto.sortOrder !== undefined) {
      data.sortOrder = requireNonNegativeInt(dto.sortOrder, 'sortOrder');
    }
    return data;
  }

  protected override async assertDeletable(
    row: TaxiDynamicStepWithOptions,
  ): Promise<void> {
    if (row.systemKey) {
      throw new ConflictError(
        ERROR_CODES.TAXI_STEP_SYSTEM,
        ERROR_MESSAGES.TAXI_STEP_SYSTEM(row.title),
      );
    }
  }
}
