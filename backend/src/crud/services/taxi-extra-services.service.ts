import { Injectable } from '@nestjs/common';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import type { TaxiExtraService } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  CrudService,
  requireNonEmptyString,
  requireNonNegativeInt,
  type CrudDelegate,
} from '../crud.service.js';
import {
  CreateTaxiExtraServiceRequestDto,
  TaxiExtraServiceListDto,
  UpdateTaxiExtraServiceRequestDto,
} from '../dto/taxi-catalog.dto.js';

/**
 * Extra services CRUD on the generic stack — a pure hooks descendant: the
 * base flow covers all four operations (design D3). `isCarFeature: true`
 * marks services that require car equipment (design D11 matching).
 */
@Injectable()
export class TaxiExtraServicesService extends CrudService<
  TaxiExtraService,
  TaxiExtraServiceListDto,
  CreateTaxiExtraServiceRequestDto,
  UpdateTaxiExtraServiceRequestDto
> {
  protected readonly delegate: CrudDelegate<TaxiExtraService>;

  protected readonly label = 'Service';

  protected readonly listOrder = [
    { sortOrder: 'asc' },
    { name: 'asc' },
  ] as const;

  constructor(prisma: PrismaService) {
    super(prisma);
    this.delegate =
      prisma.taxiExtraService as unknown as CrudDelegate<TaxiExtraService>;
  }

  protected mapToDto(rows: TaxiExtraService[]): TaxiExtraServiceListDto {
    return { services: rows };
  }

  protected async validateCreate(
    dto: CreateTaxiExtraServiceRequestDto,
  ): Promise<Record<string, unknown>> {
    const name = requireNonEmptyString(dto.name, 'name', 100);
    const surcharge = requireNonNegativeInt(dto.surcharge, 'surcharge');
    await this.ensureUnique(
      { name },
      ERROR_CODES.TAXI_SERVICE_NAME_CONFLICT,
      ERROR_MESSAGES.TAXI_SERVICE_NAME_CONFLICT(name),
    );
    return {
      name,
      surcharge,
      isCarFeature: dto.isCarFeature ?? false,
      isActive: dto.isActive ?? true,
      sortOrder: dto.sortOrder ?? 0,
    };
  }

  protected async validateUpdate(
    id: string,
    dto: UpdateTaxiExtraServiceRequestDto,
  ): Promise<Record<string, unknown>> {
    if (dto.name !== undefined) {
      const name = requireNonEmptyString(dto.name, 'name', 100);
      await this.ensureUnique(
        { name },
        ERROR_CODES.TAXI_SERVICE_NAME_CONFLICT,
        ERROR_MESSAGES.TAXI_SERVICE_NAME_CONFLICT(name),
        id,
      );
      dto = { ...dto, name };
    }
    if (dto.surcharge !== undefined) {
      dto = {
        ...dto,
        surcharge: requireNonNegativeInt(dto.surcharge, 'surcharge'),
      };
    }
    return {
      name: dto.name,
      surcharge: dto.surcharge,
      isCarFeature: dto.isCarFeature,
      isActive: dto.isActive,
      sortOrder: dto.sortOrder,
    };
  }
}
