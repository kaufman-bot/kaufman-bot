import { Injectable, inject, signal } from '@angular/core';
import type {
  TaxiOrderDto,
  UpdateTaxiOrderStatusRequestDto,
} from '../../../../../backend/test/generated/client';
import { Sdk } from '../../../../../backend/test/generated/client';
import { createFrontendClient } from '../../crud/sdk-client';
import { unwrap } from '../../crud/sdk-error';
import { SessionService } from '../../session.service';

/** Re-exported DTO types so pages import the API contract from one place. */
export type { TaxiOrderDto } from '../../../../../backend/test/generated/client';

/** Statuses the admin may switch a submitted order to. */
export type TaxiOrderStatus = TaxiOrderDto['status'];

/**
 * Admin view over submitted taxi orders (domain, design D5). `loadOrders`
 * refreshes the reactive signals and swallows errors into the `ordersError`
 * signal; `updateOrderStatus` re-throws `TaxiApiError` and patches the
 * updated order in place — the current filter stays visible without a
 * refetch.
 */
@Injectable({ providedIn: 'root' })
export class TaxiOrdersService {
  private readonly sdk = new Sdk({
    client: createFrontendClient(inject(SessionService)),
  });

  readonly orders = signal<TaxiOrderDto[]>([]);
  readonly ordersLoading = signal(false);
  readonly ordersError = signal<string | null>(null);

  async loadOrders(status?: TaxiOrderStatus): Promise<void> {
    this.ordersLoading.set(true);
    this.ordersError.set(null);
    try {
      const dto = await unwrap(
        this.sdk.taxiOrdersControllerListV1({
          query: status ? { status } : undefined,
        }),
      );
      this.orders.set(dto.orders);
    } catch (error) {
      this.ordersError.set(
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      this.ordersLoading.set(false);
    }
  }

  async updateOrderStatus(
    id: string,
    body: UpdateTaxiOrderStatusRequestDto,
  ): Promise<void> {
    const updated = await unwrap(
      this.sdk.taxiOrdersControllerUpdateStatusV1({ path: { id }, body }),
    );
    // Patch in place: keeps the current filter visible without a refetch.
    this.orders.update((list) =>
      list.map((order) => (order.id === updated.id ? updated : order)),
    );
  }
}
