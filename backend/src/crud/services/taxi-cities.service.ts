import { Injectable } from '@nestjs/common';
import { ValidationError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import type { TaxiCity } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  CrudService,
  requireNonEmptyString,
  requireNonNegativeInt,
  type CrudDelegate,
} from '../crud.service.js';
import {
  CreateTaxiCityRequestDto,
  TaxiCityListDto,
  UpdateTaxiCityRequestDto,
} from '../dto/taxi-catalog.dto.js';

/**
 * Cities CRUD on the generic stack (design D3). `remove` overrides the
 * whole flow: price pairs cascade via FK and DRAFT wizard orders that
 * reference the city reset (deleted) in one transaction, while confirmed
 * orders keep the city alive — the admin must resolve those first
 * (spec: «Удаление пункта с заказами»).
 */
@Injectable()
export class TaxiCitiesService extends CrudService<
  TaxiCity,
  TaxiCityListDto,
  CreateTaxiCityRequestDto,
  UpdateTaxiCityRequestDto
> {
  protected readonly delegate: CrudDelegate<TaxiCity>;

  protected readonly label = 'City';

  protected readonly listOrder = [{ distanceKm: 'asc' }] as const;

  constructor(prisma: PrismaService) {
    super(prisma);
    this.delegate = prisma.taxiCity as unknown as CrudDelegate<TaxiCity>;
  }

  protected mapToDto(rows: TaxiCity[]): TaxiCityListDto {
    return { cities: rows };
  }

  protected async validateCreate(
    dto: CreateTaxiCityRequestDto,
  ): Promise<Record<string, unknown>> {
    const name = requireNonEmptyString(dto.name, 'name', 100);
    const distanceKm = requireNonNegativeInt(dto.distanceKm, 'distanceKm');
    await this.ensureUnique(
      { name },
      ERROR_CODES.TAXI_CITY_NAME_CONFLICT,
      ERROR_MESSAGES.TAXI_CITY_NAME_CONFLICT(name),
    );
    return {
      name,
      distanceKm,
      isActive: dto.isActive ?? true,
      sortOrder: dto.sortOrder ?? 0,
    };
  }

  protected async validateUpdate(
    id: string,
    dto: UpdateTaxiCityRequestDto,
  ): Promise<Record<string, unknown>> {
    if (dto.name !== undefined) {
      const name = requireNonEmptyString(dto.name, 'name', 100);
      await this.ensureUnique(
        { name },
        ERROR_CODES.TAXI_CITY_NAME_CONFLICT,
        ERROR_MESSAGES.TAXI_CITY_NAME_CONFLICT(name),
        id,
      );
      dto = { ...dto, name };
    }
    if (dto.distanceKm !== undefined) {
      dto = {
        ...dto,
        distanceKm: requireNonNegativeInt(dto.distanceKm, 'distanceKm'),
      };
    }
    return {
      name: dto.name,
      distanceKm: dto.distanceKm,
      isActive: dto.isActive,
      sortOrder: dto.sortOrder,
    };
  }

  override async remove(id: string): Promise<void> {
    await this.requireExisting(id);
    const confirmedOrders = await this.prisma.taxiOrder.count({
      where: {
        OR: [{ fromCityId: id }, { toCityId: id }],
        status: { not: 'DRAFT' },
      },
    });
    if (confirmedOrders > 0) {
      throw new ValidationError(
        ERROR_CODES.TAXI_CITY_REFERENCED,
        ERROR_MESSAGES.TAXI_CITY_REFERENCED,
      );
    }
    await this.prisma.$transaction([
      this.prisma.taxiOrder.deleteMany({
        where: { OR: [{ fromCityId: id }, { toCityId: id }], status: 'DRAFT' },
      }),
      this.prisma.taxiCity.delete({ where: { id } }),
    ]);
  }
}
