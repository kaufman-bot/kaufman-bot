import { Injectable } from '@nestjs/common';
import { NotFoundError, ValidationError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { parseOrThrow } from '../../errors/zod-parse.js';
import type { TaxiCar } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  taxiCarFeatureIdsErrorCode,
  taxiCarFeatureIdsSchema,
} from '../../schemas/taxi-car-feature-ids.schema.js';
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
import type { TaxiDriverWithCars } from '../interfaces/taxi-driver-with-cars.interface.js';
import { driverInclude, ensureCarsNotBusy } from './taxi-catalog.helpers.js';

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
      ERROR_CODES.TAXI_CAR_NAME_CONFLICT,
      ERROR_MESSAGES.TAXI_CAR_NAME_CONFLICT(plate),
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
        ERROR_CODES.TAXI_CAR_NAME_CONFLICT,
        ERROR_MESSAGES.TAXI_CAR_NAME_CONFLICT(plate),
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
      throw new NotFoundError(
        ERROR_CODES.TAXI_CAR_NOT_FOUND,
        ERROR_MESSAGES.TAXI_CAR_NOT_FOUND,
      );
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
    const ids = parseOrThrow(
      taxiCarFeatureIdsSchema,
      featureServiceIds,
      taxiCarFeatureIdsErrorCode,
    );
    const services = await this.prisma.taxiExtraService.findMany({
      where: { id: { in: ids } },
    });
    if (services.length !== ids.length) {
      throw new NotFoundError(
        ERROR_CODES.TAXI_CAR_FEATURE_SERVICE_NOT_FOUND,
        ERROR_MESSAGES.TAXI_CAR_FEATURE_SERVICE_NOT_FOUND,
      );
    }
    const notFeature = services.find((s) => !s.isCarFeature);
    if (notFeature) {
      throw new ValidationError(
        ERROR_CODES.TAXI_CAR_SERVICE_NOT_FEATURE,
        ERROR_MESSAGES.TAXI_CAR_SERVICE_NOT_FEATURE(notFeature.name),
      );
    }
    return ids;
  }
}
