import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  CrudService,
  requireNonEmptyString,
  type CrudDelegate,
} from '../crud.service.js';
import {
  CreateTaxiDriverRequestDto,
  TaxiDriverListDto,
  UpdateTaxiDriverRequestDto,
} from '../dto/taxi-catalog.dto.js';
import type { TaxiDriverWithCars } from '../interfaces/taxi-driver-with-cars.interface.js';
import { driverInclude, ensureCarsNotBusy } from './taxi-catalog.helpers.js';

/**
 * Drivers CRUD on the generic stack. The row include keeps cars on every
 * read/write (list answers and the delete hook need them); deletion vetoes
 * through `assertDeletable` while any of the driver's cars holds an active
 * order — the delete removes the driver together with his cars via the FK
 * cascade (design D11).
 */
@Injectable()
export class TaxiDriversService extends CrudService<
  TaxiDriverWithCars,
  TaxiDriverListDto,
  CreateTaxiDriverRequestDto,
  UpdateTaxiDriverRequestDto
> {
  protected readonly delegate: CrudDelegate<TaxiDriverWithCars>;

  protected readonly label = 'Driver';

  protected readonly listOrder = [{ createdAt: 'asc' }] as const;

  protected readonly rowInclude = driverInclude;

  constructor(prisma: PrismaService) {
    super(prisma);
    this.delegate =
      prisma.taxiDriver as unknown as CrudDelegate<TaxiDriverWithCars>;
  }

  protected mapToDto(rows: TaxiDriverWithCars[]): TaxiDriverListDto {
    return { drivers: rows };
  }

  protected async validateCreate(
    dto: CreateTaxiDriverRequestDto,
  ): Promise<Record<string, unknown>> {
    const fullName = requireNonEmptyString(dto.fullName, 'fullName', 100);
    const phone = requireNonEmptyString(dto.phone, 'phone', 100);
    return { fullName, phone, isActive: dto.isActive ?? true };
  }

  protected async validateUpdate(
    id: string,
    dto: UpdateTaxiDriverRequestDto,
  ): Promise<Record<string, unknown>> {
    if (dto.fullName !== undefined) {
      dto = {
        ...dto,
        fullName: requireNonEmptyString(dto.fullName, 'fullName', 100),
      };
    }
    if (dto.phone !== undefined) {
      dto = { ...dto, phone: requireNonEmptyString(dto.phone, 'phone', 100) };
    }
    return { fullName: dto.fullName, phone: dto.phone, isActive: dto.isActive };
  }

  protected override async assertDeletable(row: TaxiDriverWithCars) {
    await ensureCarsNotBusy(
      this.prisma,
      row.cars.map((car) => car.id),
    );
  }
}
