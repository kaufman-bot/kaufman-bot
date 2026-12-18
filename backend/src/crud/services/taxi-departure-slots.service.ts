import { Injectable } from '@nestjs/common';
import type { TaxiDepartureSlot } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  CrudService,
  requireHhMm,
  type CrudDelegate,
} from '../crud.service.js';
import {
  CreateTaxiDepartureSlotRequestDto,
  TaxiDepartureSlotListDto,
  UpdateTaxiDepartureSlotRequestDto,
} from '../dto/taxi-catalog.dto.js';

/**
 * Departure slots CRUD on the generic stack — a pure hooks descendant: the
 * base flow covers all four operations (design D3). Times are `HH:MM` and
 * unique.
 */
@Injectable()
export class TaxiDepartureSlotsService extends CrudService<
  TaxiDepartureSlot,
  TaxiDepartureSlotListDto,
  CreateTaxiDepartureSlotRequestDto,
  UpdateTaxiDepartureSlotRequestDto
> {
  protected readonly delegate: CrudDelegate<TaxiDepartureSlot>;

  protected readonly label = 'Departure slot';

  protected readonly listOrder = [
    { sortOrder: 'asc' },
    { time: 'asc' },
  ] as const;

  constructor(prisma: PrismaService) {
    super(prisma);
    this.delegate =
      prisma.taxiDepartureSlot as unknown as CrudDelegate<TaxiDepartureSlot>;
  }

  protected mapToDto(rows: TaxiDepartureSlot[]): TaxiDepartureSlotListDto {
    return { slots: rows };
  }

  protected async validateCreate(
    dto: CreateTaxiDepartureSlotRequestDto,
  ): Promise<Record<string, unknown>> {
    const time = requireHhMm(dto.time);
    await this.ensureUnique(
      { time },
      `Departure time already exists: "${time}"`,
    );
    return {
      time,
      isActive: dto.isActive ?? true,
      sortOrder: dto.sortOrder ?? 0,
    };
  }

  protected async validateUpdate(
    id: string,
    dto: UpdateTaxiDepartureSlotRequestDto,
  ): Promise<Record<string, unknown>> {
    if (dto.time !== undefined) {
      const time = requireHhMm(dto.time);
      await this.ensureUnique(
        { time },
        `Departure time already exists: "${time}"`,
        id,
      );
      dto = { ...dto, time };
    }
    return {
      time: dto.time,
      isActive: dto.isActive,
      sortOrder: dto.sortOrder,
    };
  }
}
