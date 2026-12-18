import { signal } from '@angular/core';

/**
 * Generic reactive CRUD data source (spec generic-crud, design D5): the
 * items/loading/error signal triplet every resource used to repeat by hand.
 *
 * `load` swallows failures into `error` and leaves the previously loaded rows
 * untouched; `write` re-throws so the caller can surface the message next to
 * the form and reloads the list only after a successful write (auto-reload).
 */
export abstract class CrudDataSource<Row> {
  readonly items = signal<Row[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  /** SDK/HTTP call returning the current row list — implemented per resource. */
  protected abstract fetchItems(): Promise<Row[]>;

  /** Maps a load failure to a display message (override for HttpClient). */
  protected mapError(error: unknown): string {
    return readErrorMessage(error);
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.items.set(await this.fetchItems());
    } catch (error) {
      // Keep the previously loaded rows; only the message changes.
      this.error.set(this.mapError(error));
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * Runs a write (create/update/remove) and reloads the list on success.
   * Write failures re-throw — the list stays exactly as it was.
   */
  protected async write(operation: () => Promise<unknown>): Promise<void> {
    await operation();
    await this.load();
  }
}

/** Extracts a display message from an unknown failure. */
export function readErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
