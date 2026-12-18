import { Injectable, inject } from '@angular/core';
import type {
  CreateTaxiCarRequestDto,
  CreateTaxiCityRequestDto,
  CreateTaxiDepartureSlotRequestDto,
  CreateTaxiDriverRequestDto,
  CreateTaxiExtraServiceRequestDto,
  CreateTaxiPassengerOptionRequestDto,
  TaxiCityDto,
  TaxiDepartureSlotDto,
  TaxiDriverDto,
  TaxiExtraServiceDto,
  TaxiPassengerOptionDto,
  UpdateTaxiCarRequestDto,
  UpdateTaxiCityRequestDto,
  UpdateTaxiDepartureSlotRequestDto,
  UpdateTaxiDriverRequestDto,
  UpdateTaxiExtraServiceRequestDto,
  UpdateTaxiPassengerOptionRequestDto,
} from '../../../../../backend/test/generated/client';
import { Sdk } from '../../../../../backend/test/generated/client';
import { SessionService } from '../../session.service';
import { CrudDataSource } from '../crud-data-source';
import { createFrontendClient } from '../sdk-client';
import { unwrap } from '../sdk-error';

/** Re-exported DTO types so pages import the API contract from one place. */
export type {
  TaxiCarDto,
  TaxiCityDto,
  TaxiDepartureSlotDto,
  TaxiDriverDto,
  TaxiExtraServiceDto,
  TaxiPassengerOptionDto,
} from '../../../../../backend/test/generated/client';

/**
 * Builds a per-source SDK instance: every source gets its own client, so Jest
 * test instances never share interceptor state (see `createFrontendClient`).
 */
function createSdk(): Sdk {
  return new Sdk({ client: createFrontendClient(inject(SessionService)) });
}

/**
 * Data sources of the taxi dictionaries (crud zone, spec generic-crud): each
 * resource extends the generic CrudDataSource, so the items/loading/error
 * triplet, auto-reload after successful writes and error mapping come from
 * the stack instead of per-resource copies. Write failures re-throw
 * `TaxiApiError` for the pages to show near the form; the list reloads only
 * after a successful write.
 */

@Injectable({ providedIn: 'root' })
export class TaxiCitiesSource extends CrudDataSource<TaxiCityDto> {
  private readonly sdk = createSdk();

  protected override async fetchItems(): Promise<TaxiCityDto[]> {
    return (await unwrap(this.sdk.taxiCatalogControllerListCitiesV1())).cities;
  }

  createCity(body: CreateTaxiCityRequestDto): Promise<void> {
    return this.write(() =>
      unwrap(this.sdk.taxiCatalogControllerCreateCityV1({ body })),
    );
  }

  updateCity(id: string, body: UpdateTaxiCityRequestDto): Promise<void> {
    return this.write(() =>
      unwrap(
        this.sdk.taxiCatalogControllerUpdateCityV1({ path: { id }, body }),
      ),
    );
  }

  removeCity(id: string): Promise<void> {
    return this.write(() =>
      unwrap(this.sdk.taxiCatalogControllerRemoveCityV1({ path: { id } })),
    );
  }
}

@Injectable({ providedIn: 'root' })
export class TaxiServicesSource extends CrudDataSource<TaxiExtraServiceDto> {
  private readonly sdk = createSdk();

  protected override async fetchItems(): Promise<TaxiExtraServiceDto[]> {
    return (await unwrap(this.sdk.taxiCatalogControllerListServicesV1()))
      .services;
  }

  createService(body: CreateTaxiExtraServiceRequestDto): Promise<void> {
    return this.write(() =>
      unwrap(this.sdk.taxiCatalogControllerCreateServiceV1({ body })),
    );
  }

  updateService(
    id: string,
    body: UpdateTaxiExtraServiceRequestDto,
  ): Promise<void> {
    return this.write(() =>
      unwrap(
        this.sdk.taxiCatalogControllerUpdateServiceV1({ path: { id }, body }),
      ),
    );
  }

  removeService(id: string): Promise<void> {
    return this.write(() =>
      unwrap(this.sdk.taxiCatalogControllerRemoveServiceV1({ path: { id } })),
    );
  }
}

@Injectable({ providedIn: 'root' })
export class TaxiSlotsSource extends CrudDataSource<TaxiDepartureSlotDto> {
  private readonly sdk = createSdk();

  protected override async fetchItems(): Promise<TaxiDepartureSlotDto[]> {
    return (await unwrap(this.sdk.taxiCatalogControllerListDepartureSlotsV1()))
      .slots;
  }

  createSlot(body: CreateTaxiDepartureSlotRequestDto): Promise<void> {
    return this.write(() =>
      unwrap(this.sdk.taxiCatalogControllerCreateDepartureSlotV1({ body })),
    );
  }

  updateSlot(
    id: string,
    body: UpdateTaxiDepartureSlotRequestDto,
  ): Promise<void> {
    return this.write(() =>
      unwrap(
        this.sdk.taxiCatalogControllerUpdateDepartureSlotV1({
          path: { id },
          body,
        }),
      ),
    );
  }

  removeSlot(id: string): Promise<void> {
    return this.write(() =>
      unwrap(
        this.sdk.taxiCatalogControllerRemoveDepartureSlotV1({ path: { id } }),
      ),
    );
  }
}

@Injectable({ providedIn: 'root' })
export class TaxiPassengerOptionsSource extends CrudDataSource<TaxiPassengerOptionDto> {
  private readonly sdk = createSdk();

  protected override async fetchItems(): Promise<TaxiPassengerOptionDto[]> {
    return (
      await unwrap(this.sdk.taxiCatalogControllerListPassengerOptionsV1())
    ).options;
  }

  createPassengerOption(
    body: CreateTaxiPassengerOptionRequestDto,
  ): Promise<void> {
    return this.write(() =>
      unwrap(this.sdk.taxiCatalogControllerCreatePassengerOptionV1({ body })),
    );
  }

  updatePassengerOption(
    id: string,
    body: UpdateTaxiPassengerOptionRequestDto,
  ): Promise<void> {
    return this.write(() =>
      unwrap(
        this.sdk.taxiCatalogControllerUpdatePassengerOptionV1({
          path: { id },
          body,
        }),
      ),
    );
  }

  removePassengerOption(id: string): Promise<void> {
    return this.write(() =>
      unwrap(
        this.sdk.taxiCatalogControllerRemovePassengerOptionV1({
          path: { id },
        }),
      ),
    );
  }
}

@Injectable({ providedIn: 'root' })
export class TaxiDriversSource extends CrudDataSource<TaxiDriverDto> {
  private readonly sdk = createSdk();

  protected override async fetchItems(): Promise<TaxiDriverDto[]> {
    return (await unwrap(this.sdk.taxiCatalogControllerListDriversV1()))
      .drivers;
  }

  createDriver(body: CreateTaxiDriverRequestDto): Promise<void> {
    return this.write(() =>
      unwrap(this.sdk.taxiCatalogControllerCreateDriverV1({ body })),
    );
  }

  updateDriver(id: string, body: UpdateTaxiDriverRequestDto): Promise<void> {
    return this.write(() =>
      unwrap(
        this.sdk.taxiCatalogControllerUpdateDriverV1({ path: { id }, body }),
      ),
    );
  }

  removeDriver(id: string): Promise<void> {
    return this.write(() =>
      unwrap(this.sdk.taxiCatalogControllerRemoveDriverV1({ path: { id } })),
    );
  }

  createCar(driverId: string, body: CreateTaxiCarRequestDto): Promise<void> {
    return this.write(() =>
      unwrap(
        this.sdk.taxiCatalogControllerCreateCarV1({
          path: { driverId },
          body,
        }),
      ),
    );
  }

  updateCar(
    driverId: string,
    carId: string,
    body: UpdateTaxiCarRequestDto,
  ): Promise<void> {
    return this.write(() =>
      unwrap(
        this.sdk.taxiCatalogControllerUpdateCarV1({
          path: { driverId, carId },
          body,
        }),
      ),
    );
  }

  removeCar(driverId: string, carId: string): Promise<void> {
    return this.write(() =>
      unwrap(
        this.sdk.taxiCatalogControllerRemoveCarV1({
          path: { driverId, carId },
        }),
      ),
    );
  }
}
