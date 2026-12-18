import { Injectable, inject, signal } from '@angular/core';
import type {
  AutoCalcResultDto,
  TaxiPriceMatrixDto,
} from '../../../../../backend/test/generated/client';
import { Sdk } from '../../../../../backend/test/generated/client';
import { createFrontendClient } from '../../crud/sdk-client';
import { unwrap } from '../../crud/sdk-error';
import { SessionService } from '../../session.service';

/** Re-exported DTO types so pages import the API contract from one place. */
export type {
  TaxiPriceMatrixCityDto,
  TaxiPriceMatrixDto,
} from '../../../../../backend/test/generated/client';

/**
 * Price matrix of the taxi domain (design D5): read the city-pair grid, set
 * one pair's price, and run the domain autoCalc. Read methods refresh reactive
 * signals and swallow errors into the `matrixError` signal; write methods
 * re-throw `TaxiApiError` so the page can show the message near the form, and
 * reload the matrix on success.
 */
@Injectable({ providedIn: 'root' })
export class TaxiPricingService {
  private readonly sdk = new Sdk({
    client: createFrontendClient(inject(SessionService)),
  });

  readonly matrix = signal<TaxiPriceMatrixDto | null>(null);
  readonly matrixLoading = signal(false);
  readonly matrixError = signal<string | null>(null);

  async loadMatrix(): Promise<void> {
    this.matrixLoading.set(true);
    this.matrixError.set(null);
    try {
      this.matrix.set(
        await unwrap(this.sdk.taxiPriceMatrixControllerGetMatrixV1()),
      );
    } catch (error) {
      this.matrixError.set(
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      this.matrixLoading.set(false);
    }
  }

  async setPairPrice(
    fromCityId: string,
    toCityId: string,
    price: number,
  ): Promise<void> {
    await unwrap(
      this.sdk.taxiPriceMatrixControllerSetPairPriceV1({
        path: { fromCityId, toCityId },
        body: { price },
      }),
    );
    await this.loadMatrix();
  }

  async autoCalc(price: number): Promise<AutoCalcResultDto> {
    const result = await unwrap(
      this.sdk.taxiPriceMatrixControllerAutoCalcV1({ body: { price } }),
    );
    await this.loadMatrix();
    return result;
  }
}
