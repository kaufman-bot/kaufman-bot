import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { TaxiCarsService } from './taxi-cars.service.js';
import { TaxiCitiesService } from './taxi-cities.service.js';
import { TaxiDriversService } from './taxi-drivers.service.js';
import { TaxiExtraServicesService } from './taxi-extra-services.service.js';

/** Asserts the promise rejects with a domain error carrying code+message. */
const expectDomainError = async (
  promise: Promise<unknown>,
  code: string,
  message: string,
): Promise<void> => {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AppError);
  expect((caught as AppError).code).toBe(code);
  expect((caught as AppError).message).toBe(message);
};

const makePrismaMock = () => {
  const cityFindUnique = vi.fn();
  const cityFindMany = vi.fn().mockResolvedValue([]);
  const cityCreate = vi.fn();
  const cityUpdate = vi.fn();
  const cityDelete = vi.fn();
  const cityDeleteMany = vi.fn().mockResolvedValue({ count: 0 });

  const serviceFindUnique = vi.fn();
  const serviceFindMany = vi.fn().mockResolvedValue([]);
  const serviceCreate = vi.fn();
  const serviceUpdate = vi.fn();
  const serviceDelete = vi.fn();

  const driverFindUnique = vi.fn();
  const driverFindMany = vi.fn().mockResolvedValue([]);
  const driverCreate = vi.fn();
  const driverUpdate = vi.fn();
  const driverDelete = vi.fn();

  const carFindUnique = vi.fn();
  const carCreate = vi.fn();
  const carUpdate = vi.fn();
  const carDelete = vi.fn();

  const orderCount = vi.fn().mockResolvedValue(0);
  const orderDeleteMany = vi.fn().mockResolvedValue({ count: 0 });
  const transaction = vi.fn().mockImplementation(async (ops) => ops);

  return {
    instance: {
      taxiCity: {
        findUnique: cityFindUnique,
        findMany: cityFindMany,
        create: cityCreate,
        update: cityUpdate,
        delete: cityDelete,
        deleteMany: cityDeleteMany,
      },
      taxiExtraService: {
        findUnique: serviceFindUnique,
        findMany: serviceFindMany,
        create: serviceCreate,
        update: serviceUpdate,
        delete: serviceDelete,
      },
      taxiDriver: {
        findUnique: driverFindUnique,
        findMany: driverFindMany,
        create: driverCreate,
        update: driverUpdate,
        delete: driverDelete,
      },
      taxiCar: {
        findUnique: carFindUnique,
        create: carCreate,
        update: carUpdate,
        delete: carDelete,
      },
      taxiOrder: {
        count: orderCount,
        deleteMany: orderDeleteMany,
      },
      $transaction: transaction,
    } as any,
    cityFindUnique,
    cityFindMany,
    cityCreate,
    cityUpdate,
    cityDelete,
    cityDeleteMany,
    serviceFindUnique,
    serviceFindMany,
    serviceCreate,
    serviceUpdate,
    driverFindUnique,
    driverFindMany,
    driverCreate,
    driverUpdate,
    driverDelete,
    carFindUnique,
    carCreate,
    carUpdate,
    carDelete,
    orderCount,
    orderDeleteMany,
    transaction,
  };
};

describe('Taxi dictionaries (cities, services)', () => {
  let prisma: ReturnType<typeof makePrismaMock>;
  let cities: TaxiCitiesService;
  let extraServices: TaxiExtraServicesService;

  beforeEach(() => {
    vi.clearAllMocks();
    prisma = makePrismaMock();
    cities = new TaxiCitiesService(prisma.instance);
    extraServices = new TaxiExtraServicesService(prisma.instance);
  });

  // ─── cities ─────────────────────────────────────────────────────────────

  describe('createCity', () => {
    it('creates a city trimming the name and applying defaults', async () => {
      prisma.cityFindUnique.mockResolvedValue(null);
      prisma.cityCreate.mockResolvedValue({
        id: 'city-1',
        name: 'Клин',
        distanceKm: 84,
        isActive: true,
        sortOrder: 0,
      });

      const result = await cities.create({
        name: '  Клин ',
        distanceKm: 84,
      });

      expect(result.name).toBe('Клин');
      expect(prisma.cityCreate).toHaveBeenCalledWith({
        data: {
          name: 'Клин',
          distanceKm: 84,
          isActive: true,
          sortOrder: 0,
        },
      });
    });

    it('rejects a duplicate name with 409', async () => {
      prisma.cityFindUnique.mockResolvedValue({ id: 'city-0', name: 'Клин' });

      await expectDomainError(
        cities.create({ name: 'Клин', distanceKm: 84 }),
        ERROR_CODES.TAXI_CITY_NAME_CONFLICT,
        ERROR_MESSAGES.TAXI_CITY_NAME_CONFLICT('Клин'),
      );
      expect(prisma.cityCreate).not.toHaveBeenCalled();
    });

    it('rejects a negative or non-integer distanceKm with 400', async () => {
      await expectDomainError(
        cities.create({ name: 'Клин', distanceKm: -5 }),
        ERROR_CODES.VALIDATION_NON_NEGATIVE_INT,
        ERROR_MESSAGES.VALIDATION_NON_NEGATIVE_INT('distanceKm'),
      );
      await expectDomainError(
        cities.create({ name: 'Клин', distanceKm: 1.5 }),
        ERROR_CODES.VALIDATION_NON_NEGATIVE_INT,
        ERROR_MESSAGES.VALIDATION_NON_NEGATIVE_INT('distanceKm'),
      );
      await expectDomainError(
        cities.create({ name: '', distanceKm: 1 }),
        ERROR_CODES.VALIDATION_NON_EMPTY_STRING,
        ERROR_MESSAGES.VALIDATION_NON_EMPTY_STRING('name'),
      );
    });
  });

  describe('updateCity', () => {
    it('throws 404 for an unknown city', async () => {
      prisma.cityFindUnique.mockResolvedValue(null);
      await expectDomainError(
        cities.update('nope', { distanceKm: 10 }),
        ERROR_CODES.COMMON_NOT_FOUND,
        ERROR_MESSAGES.COMMON_NOT_FOUND('City'),
      );
    });

    it('keeps another city with the same name conflicting (409)', async () => {
      // The update hook checks the name first: the lookup must return a
      // foreign city (different id) holding the requested name.
      prisma.cityFindUnique
        .mockResolvedValueOnce({ id: 'city-2', name: 'B' })
        .mockResolvedValueOnce({ id: 'city-2', name: 'B' });
      await expectDomainError(
        cities.update('city-1', { name: 'B' }),
        ERROR_CODES.TAXI_CITY_NAME_CONFLICT,
        ERROR_MESSAGES.TAXI_CITY_NAME_CONFLICT('B'),
      );
    });
  });

  describe('removeCity', () => {
    it('deletes draft orders referencing the city, then the city', async () => {
      prisma.cityFindUnique.mockResolvedValue({ id: 'city-1', name: 'Тверь' });
      prisma.orderCount.mockResolvedValue(0);

      await cities.remove('city-1');

      expect(prisma.transaction).toHaveBeenCalledTimes(1);
      const ops = prisma.transaction.mock.calls[0][0] as unknown[];
      expect(ops).toHaveLength(2);
      expect(prisma.orderDeleteMany).toHaveBeenCalledWith({
        where: {
          OR: [{ fromCityId: 'city-1' }, { toCityId: 'city-1' }],
          status: 'DRAFT',
        },
      });
      expect(prisma.cityDelete).toHaveBeenCalledWith({
        where: { id: 'city-1' },
      });
    });

    it('rejects deletion when a submitted order references the city (400)', async () => {
      prisma.cityFindUnique.mockResolvedValue({ id: 'city-1', name: 'Тверь' });
      prisma.orderCount.mockResolvedValue(2);

      await expectDomainError(
        cities.remove('city-1'),
        ERROR_CODES.TAXI_CITY_REFERENCED,
        ERROR_MESSAGES.TAXI_CITY_REFERENCED,
      );
      expect(prisma.cityDelete).not.toHaveBeenCalled();
      expect(prisma.orderDeleteMany).not.toHaveBeenCalled();
    });

    it('throws 404 for an unknown city', async () => {
      prisma.cityFindUnique.mockResolvedValue(null);
      await expectDomainError(
        cities.remove('nope'),
        ERROR_CODES.COMMON_NOT_FOUND,
        ERROR_MESSAGES.COMMON_NOT_FOUND('City'),
      );
    });
  });

  // ─── extra services ─────────────────────────────────────────────────────

  describe('createService', () => {
    it('stores the car-feature flag and defaults', async () => {
      prisma.serviceFindUnique.mockResolvedValue(null);
      prisma.serviceCreate.mockResolvedValue({
        id: 'svc-1',
        name: 'Детское кресло',
      });

      await extraServices.create({ name: 'Детское кресло', surcharge: 300 });

      expect(prisma.serviceCreate).toHaveBeenCalledWith({
        data: {
          name: 'Детское кресло',
          surcharge: 300,
          isCarFeature: false,
          isActive: true,
          sortOrder: 0,
        },
      });
    });

    it('rejects a negative surcharge and a duplicate name', async () => {
      await expectDomainError(
        extraServices.create({ name: 'X', surcharge: -1 }),
        ERROR_CODES.VALIDATION_NON_NEGATIVE_INT,
        ERROR_MESSAGES.VALIDATION_NON_NEGATIVE_INT('surcharge'),
      );

      prisma.serviceFindUnique.mockResolvedValue({ id: 'svc-0', name: 'X' });
      await expectDomainError(
        extraServices.create({ name: 'X', surcharge: 0 }),
        ERROR_CODES.TAXI_SERVICE_NAME_CONFLICT,
        ERROR_MESSAGES.TAXI_SERVICE_NAME_CONFLICT('X'),
      );
    });
  });

  // ─── lists ──────────────────────────────────────────────────────────────────

  describe('lists', () => {
    it('return dictionaries shaped as List DTOs', async () => {
      prisma.cityFindMany.mockResolvedValue([{ id: 'c1', name: 'Москва' }]);
      prisma.serviceFindMany.mockResolvedValue([{ id: 's1', name: 'X' }]);

      expect(await cities.list()).toEqual({
        cities: [{ id: 'c1', name: 'Москва' }],
      });
      expect(await extraServices.list()).toEqual({
        services: [{ id: 's1', name: 'X' }],
      });
    });
  });
});

describe('Taxi drivers and cars', () => {
  let prisma: ReturnType<typeof makePrismaMock>;
  let drivers: TaxiDriversService;
  let cars: TaxiCarsService;

  beforeEach(() => {
    vi.clearAllMocks();
    prisma = makePrismaMock();
    drivers = new TaxiDriversService(prisma.instance);
    cars = new TaxiCarsService(prisma.instance);
  });

  describe('createDriver', () => {
    it('trims names and applies defaults', async () => {
      prisma.driverCreate.mockResolvedValue({ id: 'drv-1' });

      await drivers.create({
        fullName: ' Иван Петров ',
        phone: '+7 900',
      });

      expect(prisma.driverCreate).toHaveBeenCalledWith({
        data: { fullName: 'Иван Петров', phone: '+7 900', isActive: true },
        include: expect.anything(),
      });
    });

    it('rejects empty fullName or phone with 400', async () => {
      await expectDomainError(
        drivers.create({ fullName: '', phone: '+7 900' }),
        ERROR_CODES.VALIDATION_NON_EMPTY_STRING,
        ERROR_MESSAGES.VALIDATION_NON_EMPTY_STRING('fullName'),
      );
      await expectDomainError(
        drivers.create({ fullName: 'Иван', phone: '  ' }),
        ERROR_CODES.VALIDATION_NON_EMPTY_STRING,
        ERROR_MESSAGES.VALIDATION_NON_EMPTY_STRING('phone'),
      );
    });
  });

  describe('createCar', () => {
    const driverId = 'drv-1';

    it('connects car-feature services and stores required seats', async () => {
      prisma.driverFindUnique.mockResolvedValue({ id: driverId, cars: [] });
      prisma.serviceFindMany.mockResolvedValue([
        { id: 'svc-a', name: 'Кресло', isCarFeature: true },
        { id: 'svc-b', name: 'Курение', isCarFeature: true },
      ]);
      prisma.carFindUnique.mockResolvedValue(null);
      prisma.carCreate.mockResolvedValue({ id: 'car-1', plate: 'А123ВС77' });

      await cars.create(driverId, {
        model: 'Camry',
        plate: 'А123ВС77',
        seats: 4,
        featureServiceIds: ['svc-a', 'svc-b', 'svc-a'],
      });

      const args = prisma.carCreate.mock.calls[0][0] as {
        data: { seats: number; features: { connect: unknown[] } };
      };
      expect(args.data.seats).toBe(4);
      expect(args.data.features.connect).toEqual([
        { id: 'svc-a' },
        { id: 'svc-b' },
      ]);
    });

    it('rejects seats <= 0 or non-integer with 400', async () => {
      prisma.driverFindUnique.mockResolvedValue({ id: driverId, cars: [] });
      for (const seats of [0, -2, 3.5]) {
        await expectDomainError(
          cars.create(driverId, {
            model: 'Camry',
            plate: 'А123ВС77',
            seats,
          }),
          ERROR_CODES.VALIDATION_POSITIVE_INT,
          ERROR_MESSAGES.VALIDATION_POSITIVE_INT('seats'),
        );
      }
      expect(prisma.carCreate).not.toHaveBeenCalled();
    });

    it('rejects a duplicate plate with 409', async () => {
      prisma.driverFindUnique.mockResolvedValue({ id: driverId, cars: [] });
      prisma.carFindUnique.mockResolvedValue({
        id: 'car-0',
        plate: 'А123ВС77',
      });

      await expectDomainError(
        cars.create(driverId, {
          model: 'Camry',
          plate: 'А123ВС77',
          seats: 4,
        }),
        ERROR_CODES.TAXI_CAR_NAME_CONFLICT,
        ERROR_MESSAGES.TAXI_CAR_NAME_CONFLICT('А123ВС77'),
      );
    });

    it('rejects a non-car-feature service with 400', async () => {
      prisma.driverFindUnique.mockResolvedValue({ id: driverId, cars: [] });
      prisma.serviceFindMany.mockResolvedValue([
        { id: 'svc-x', name: 'Вода', isCarFeature: false },
      ]);

      await expectDomainError(
        cars.create(driverId, {
          model: 'Camry',
          plate: 'X001',
          seats: 2,
          featureServiceIds: ['svc-x'],
        }),
        ERROR_CODES.TAXI_CAR_SERVICE_NOT_FEATURE,
        ERROR_MESSAGES.TAXI_CAR_SERVICE_NOT_FEATURE('Вода'),
      );
      expect(prisma.carCreate).not.toHaveBeenCalled();
    });

    it('rejects an unknown service id with 404', async () => {
      prisma.driverFindUnique.mockResolvedValue({ id: driverId, cars: [] });
      prisma.serviceFindMany.mockResolvedValue([]);

      await expectDomainError(
        cars.create(driverId, {
          model: 'Camry',
          plate: 'X001',
          seats: 2,
          featureServiceIds: ['ghost'],
        }),
        ERROR_CODES.TAXI_CAR_FEATURE_SERVICE_NOT_FOUND,
        ERROR_MESSAGES.TAXI_CAR_FEATURE_SERVICE_NOT_FOUND,
      );
    });

    it('rejects an unknown driver with 404', async () => {
      prisma.driverFindUnique.mockResolvedValue(null);
      await expectDomainError(
        cars.create('ghost', { model: 'Camry', plate: 'X001', seats: 2 }),
        ERROR_CODES.COMMON_NOT_FOUND,
        ERROR_MESSAGES.COMMON_NOT_FOUND('Driver'),
      );
    });
  });

  describe('removeCar / removeDriver', () => {
    it('blocks deleting a busy car with 400', async () => {
      prisma.driverFindUnique.mockResolvedValue({ id: 'drv-1', cars: [] });
      prisma.carFindUnique.mockResolvedValue({
        id: 'car-1',
        driverId: 'drv-1',
        features: [],
      });
      prisma.orderCount.mockResolvedValue(1);

      await expectDomainError(
        cars.remove('drv-1', 'car-1'),
        ERROR_CODES.TAXI_CAR_BUSY,
        ERROR_MESSAGES.TAXI_CAR_BUSY,
      );
      expect(prisma.carDelete).not.toHaveBeenCalled();
      expect(prisma.orderCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            carId: { in: ['car-1'] },
            status: { in: ['NEW', 'CONFIRMED'] },
          }),
        }),
      );
    });

    it('deletes a free car', async () => {
      prisma.driverFindUnique.mockResolvedValue({ id: 'drv-1', cars: [] });
      prisma.carFindUnique.mockResolvedValue({
        id: 'car-1',
        driverId: 'drv-1',
        features: [],
      });
      prisma.orderCount.mockResolvedValue(0);

      await cars.remove('drv-1', 'car-1');
      expect(prisma.carDelete).toHaveBeenCalledWith({ where: { id: 'car-1' } });
    });

    it('blocks deleting a driver whose car is busy with 400', async () => {
      prisma.driverFindUnique.mockResolvedValue({
        id: 'drv-1',
        cars: [{ id: 'car-1' }, { id: 'car-2' }],
      });
      prisma.orderCount.mockResolvedValue(1);

      await expectDomainError(
        drivers.remove('drv-1'),
        ERROR_CODES.TAXI_CAR_BUSY,
        ERROR_MESSAGES.TAXI_CAR_BUSY,
      );
      expect(prisma.driverDelete).not.toHaveBeenCalled();
      expect(prisma.orderCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            carId: { in: ['car-1', 'car-2'] },
          }),
        }),
      );
    });

    it('deletes a driver when all his cars are free', async () => {
      prisma.driverFindUnique.mockResolvedValue({
        id: 'drv-1',
        cars: [{ id: 'car-1' }],
      });
      prisma.orderCount.mockResolvedValue(0);

      await drivers.remove('drv-1');
      expect(prisma.driverDelete).toHaveBeenCalledWith({
        where: { id: 'drv-1' },
      });
    });

    it('rejects a car outside the driver with 404', async () => {
      prisma.driverFindUnique.mockResolvedValue({ id: 'drv-1', cars: [] });
      prisma.carFindUnique.mockResolvedValue({
        id: 'car-9',
        driverId: 'drv-other',
        features: [],
      });

      await expectDomainError(
        cars.remove('drv-1', 'car-9'),
        ERROR_CODES.TAXI_CAR_NOT_FOUND,
        ERROR_MESSAGES.TAXI_CAR_NOT_FOUND,
      );
    });
  });

  describe('listCars / listDrivers', () => {
    it('returns the nested list for an existing driver', async () => {
      prisma.driverFindUnique.mockResolvedValue({
        id: 'drv-1',
        cars: [{ id: 'car-1', features: [] }],
      });
      expect(await cars.list('drv-1')).toEqual({
        cars: [{ id: 'car-1', features: [] }],
      });
    });

    it('listDrivers returns the List DTO shape', async () => {
      prisma.driverFindMany.mockResolvedValue([{ id: 'drv-1', cars: [] }]);
      expect(await drivers.list()).toEqual({
        drivers: [{ id: 'drv-1', cars: [] }],
      });
    });
  });
});
