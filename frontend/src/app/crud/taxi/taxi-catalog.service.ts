import { Injectable, inject } from '@angular/core';
import type {
  CreateTaxiCarRequestDto,
  CreateTaxiCityRequestDto,
  CreateTaxiDriverRequestDto,
  CreateTaxiDynamicOptionRequestDto,
  CreateTaxiDynamicStepRequestDto,
  CreateTaxiExtraServiceRequestDto,
  TaxiCityDto,
  TaxiDriverDto,
  TaxiDynamicStepDto,
  TaxiExtraServiceDto,
  UpdateTaxiCarRequestDto,
  UpdateTaxiCityRequestDto,
  UpdateTaxiDriverRequestDto,
  UpdateTaxiDynamicOptionRequestDto,
  UpdateTaxiDynamicStepRequestDto,
  UpdateTaxiExtraServiceRequestDto,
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
  TaxiDriverDto,
  TaxiDynamicOptionDto,
  TaxiDynamicStepDto,
  TaxiExtraServiceDto,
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
export class TaxiDynamicStepsSource extends CrudDataSource<TaxiDynamicStepDto> {
  private readonly sdk = createSdk();

  protected override async fetchItems(): Promise<TaxiDynamicStepDto[]> {
    return (await unwrap(this.sdk.taxiCatalogControllerListDynamicStepsV1()))
      .steps;
  }

  createStep(body: CreateTaxiDynamicStepRequestDto): Promise<void> {
    return this.write(() =>
      unwrap(this.sdk.taxiCatalogControllerCreateDynamicStepV1({ body })),
    );
  }

  updateStep(id: string, body: UpdateTaxiDynamicStepRequestDto): Promise<void> {
    return this.write(() =>
      unwrap(
        this.sdk.taxiCatalogControllerUpdateDynamicStepV1({
          path: { id },
          body,
        }),
      ),
    );
  }

  removeStep(id: string): Promise<void> {
    return this.write(() =>
      unwrap(
        this.sdk.taxiCatalogControllerRemoveDynamicStepV1({ path: { id } }),
      ),
    );
  }

  createOption(
    stepId: string,
    body: CreateTaxiDynamicOptionRequestDto,
  ): Promise<void> {
    return this.write(() =>
      unwrap(
        this.sdk.taxiCatalogControllerCreateDynamicStepOptionV1({
          path: { id: stepId },
          body,
        }),
      ),
    );
  }

  updateOption(
    id: string,
    body: UpdateTaxiDynamicOptionRequestDto,
  ): Promise<void> {
    return this.write(() =>
      unwrap(
        this.sdk.taxiCatalogControllerUpdateDynamicOptionV1({
          path: { id },
          body,
        }),
      ),
    );
  }

  removeOption(id: string): Promise<void> {
    return this.write(() =>
      unwrap(
        this.sdk.taxiCatalogControllerRemoveDynamicOptionV1({ path: { id } }),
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
