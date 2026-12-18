import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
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
 * two dictionary columns are narrowed to the values this service writes
 * through `requireCarAttribute`/Prisma enums: carAttribute ∈ {null, 'color'},
 * systemKey ∈ {'SLOT', 'PAX', null}.
 */
export type TaxiDynamicStepWithOptions = Omit<
  TaxiDynamicStep,
  'carAttribute' | 'systemKey'
> & {
  carAttribute: 'color' | null;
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

  /** Only null (no binding) or 'color' is a legal carAttribute. */
  private requireCarAttribute(value: unknown, field: string): 'color' | null {
    if (value !== null && value !== 'color') {
      throw new BadRequestException(`${field} must be null or "color"`);
    }
    return value;
  }

  protected async validateCreate(
    dto: CreateTaxiDynamicStepRequestDto,
  ): Promise<Record<string, unknown>> {
    return {
      title: requireNonEmptyString(dto.title, 'title', 100),
      carAttribute: this.requireCarAttribute(
        dto.carAttribute ?? null,
        'carAttribute',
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
    if (dto.carAttribute !== undefined) {
      data.carAttribute = this.requireCarAttribute(
        dto.carAttribute,
        'carAttribute',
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
      throw new ConflictException(
        `System step "${row.title}" cannot be deleted`,
      );
    }
  }
}
