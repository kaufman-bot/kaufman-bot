import { BadRequestException, Injectable } from '@nestjs/common';
import type { TaxiPassengerOption } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  CrudService,
  requireNonNegativeInt,
  type CrudDelegate,
} from '../crud.service.js';
import {
  CreateTaxiPassengerOptionRequestDto,
  TaxiPassengerOptionListDto,
  UpdateTaxiPassengerOptionRequestDto,
} from '../dto/taxi-catalog.dto.js';

/**
 * Passenger-count options CRUD on the generic stack — a pure hooks
 * descendant: the base flow covers all four operations (design D3). Counts
 * are unique positive integers.
 */
@Injectable()
export class TaxiPassengerOptionsService extends CrudService<
  TaxiPassengerOption,
  TaxiPassengerOptionListDto,
  CreateTaxiPassengerOptionRequestDto,
  UpdateTaxiPassengerOptionRequestDto
> {
  protected readonly delegate: CrudDelegate<TaxiPassengerOption>;

  protected readonly label = 'Passenger option';

  protected readonly listOrder = [
    { sortOrder: 'asc' },
    { count: 'asc' },
  ] as const;

  constructor(prisma: PrismaService) {
    super(prisma);
    this.delegate =
      prisma.taxiPassengerOption as unknown as CrudDelegate<TaxiPassengerOption>;
  }

  protected mapToDto(rows: TaxiPassengerOption[]): TaxiPassengerOptionListDto {
    return { options: rows };
  }

  protected async validateCreate(
    dto: CreateTaxiPassengerOptionRequestDto,
  ): Promise<Record<string, unknown>> {
    const count = this.requirePositiveCount(dto.count);
    await this.ensureUnique(
      { count },
      `Passenger option already exists: ${count}`,
    );
    return {
      count,
      isActive: dto.isActive ?? true,
      sortOrder: dto.sortOrder ?? 0,
    };
  }

  protected async validateUpdate(
    id: string,
    dto: UpdateTaxiPassengerOptionRequestDto,
  ): Promise<Record<string, unknown>> {
    if (dto.count !== undefined) {
      const count = this.requirePositiveCount(dto.count);
      await this.ensureUnique(
        { count },
        `Passenger option already exists: ${count}`,
        id,
      );
      dto = { ...dto, count };
    }
    return {
      count: dto.count,
      isActive: dto.isActive,
      sortOrder: dto.sortOrder,
    };
  }

  private requirePositiveCount(value: unknown): number {
    const count = requireNonNegativeInt(value, 'count');
    if (count === 0) {
      throw new BadRequestException('count must be a positive integer');
    }
    return count;
  }
}
