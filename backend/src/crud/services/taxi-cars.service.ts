import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { TaxiCar } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  type CrudDelegate,
  ensureUnique,
  requireExisting,
  requireNonEmptyString,
  requirePositiveInt,
} from '../crud.service.js';
import {
  CreateTaxiCarRequestDto,
  TaxiCarListDto,
  UpdateTaxiCarRequestDto,
} from '../dto/taxi-catalog.dto.js';
import {
  driverInclude,
  ensureCarsNotBusy,
  type TaxiDriverWithCars,
} from './taxi-catalog.helpers.js';

/**
 * Cars CRUD — nested under drivers and addressed by the (driverId, carId)
 * pair instead of a row id, so the generic flow does not apply (design D3
 * escape-hatch for composite resources). The service still reuses the
 * stack's shared require*- and uniqueness helpers and the busy-car veto;
 * `featureServiceIds` keeps the unknown-id → 404 / non-car-feature → 400
 * rules (spec: только `isCarFeature`-услуги).
 */
@Injectable()
export class TaxiCarsService {
  private readonly cars: CrudDelegate<TaxiCar>;
  private readonly drivers: CrudDelegate<TaxiDriverWithCars>;

  constructor(private readonly prisma: PrismaService) {
    this.cars = prisma.taxiCar as unknown as CrudDelegate<TaxiCar>;
    this.drivers =
      prisma.taxiDriver as unknown as CrudDelegate<TaxiDriverWithCars>;
  }

  async list(driverId: string): Promise<TaxiCarListDto> {
    const driver = await requireExisting(
      this.drivers,
      driverId,
      'Driver',
      driverInclude,
    );
    return { cars: driver.cars };
  }

  async create(driverId: string, dto: CreateTaxiCarRequestDto) {
    await requireExisting(this.drivers, driverId, 'Driver', driverInclude);
    const model = requireNonEmptyString(dto.model, 'model', 100);
    const plate = requireNonEmptyString(dto.plate, 'plate');
    const seats = requirePositiveInt(dto.seats, 'seats');
    await ensureUnique(
      this.cars,
      { plate },
      `License plate already exists: "${plate}"`,
    );
    const featureIds = await this.resolveCarFeatures(dto.featureServiceIds);
    return this.cars.create({
      data: {
        model,
        plate,
        seats,
        color: dto.color ?? null,
        isActive: dto.isActive ?? true,
        driverId,
        features: featureIds
          ? { connect: featureIds.map((id) => ({ id })) }
          : undefined,
      },
      include: { features: true },
    });
  }

  async update(driverId: string, carId: string, dto: UpdateTaxiCarRequestDto) {
    await this.requireCarOfDriver(driverId, carId);
    if (dto.plate !== undefined) {
      const plate = requireNonEmptyString(dto.plate, 'plate');
      await ensureUnique(
        this.cars,
        { plate },
        `License plate already exists: "${plate}"`,
        carId,
      );
      dto = { ...dto, plate };
    }
    if (dto.seats !== undefined) {
      dto = { ...dto, seats: requirePositiveInt(dto.seats, 'seats') };
    }
    if (dto.model !== undefined) {
      dto = { ...dto, model: requireNonEmptyString(dto.model, 'model', 100) };
    }
    const featureIds = await this.resolveCarFeatures(dto.featureServiceIds);
    return this.cars.update({
      where: { id: carId },
      data: {
        model: dto.model,
        plate: dto.plate,
        seats: dto.seats,
        color: dto.color,
        isActive: dto.isActive,
        features: featureIds
          ? { set: featureIds.map((id) => ({ id })) }
          : undefined,
      },
      include: { features: true },
    });
  }

  /** Deletion of a busy car is blocked by the shared occupancy criterion. */
  async remove(driverId: string, carId: string): Promise<void> {
    await this.requireCarOfDriver(driverId, carId);
    await ensureCarsNotBusy(this.prisma, [carId]);
    await this.cars.delete({ where: { id: carId } });
  }

  private async requireCarOfDriver(driverId: string, carId: string) {
    await requireExisting(this.drivers, driverId, 'Driver', driverInclude);
    const car = await requireExisting(this.cars, carId, 'Car', {
      features: true,
    });
    if (car.driverId !== driverId) {
      throw new NotFoundException('Car not found');
    }
    return car;
  }

  /**
   * Validates `featureServiceIds`: unknown ids → 404, services without the
   * `isCarFeature` flag → 400 (spec: только `isCarFeature`-услуги).
   * Returns the deduplicated id list or `undefined` when the field is absent.
   */
  private async resolveCarFeatures(
    featureServiceIds: string[] | undefined,
  ): Promise<string[] | undefined> {
    if (featureServiceIds === undefined) {
      return undefined;
    }
    if (!Array.isArray(featureServiceIds)) {
      throw new BadRequestException(
        'featureServiceIds must be an array of service ids',
      );
    }
    const ids = [...new Set(featureServiceIds)];
    if (ids.some((id) => typeof id !== 'string' || id.length === 0)) {
      throw new BadRequestException(
        'featureServiceIds must be an array of non-empty service ids',
      );
    }
    const services = await this.prisma.taxiExtraService.findMany({
      where: { id: { in: ids } },
    });
    if (services.length !== ids.length) {
      throw new NotFoundException('Car-feature service not found');
    }
    const notFeature = services.find((s) => !s.isCarFeature);
    if (notFeature) {
      throw new BadRequestException(
        `Service "${notFeature.name}" is not a car feature`,
      );
    }
    return ids;
  }
}
