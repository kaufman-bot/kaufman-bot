import { CommonModule } from '@angular/common';
import type { TemplateRef } from '@angular/core';
import { Component, input, output } from '@angular/core';

/**
 * One configured column of the generic CRUD grid (spec generic-crud).
 */
export interface CrudGridColumn<Row> {
  /** Column header. */
  header: string;
  /** Cell text; omit when `toggle` or `cell` renders the cell instead. */
  value?: (row: Row) => string;
  /** Render the cell text in monospace (kilometrage, plates, times). */
  mono?: boolean;
  /** Boolean-toggle column: a checkbox wired to the `toggle` output. */
  toggle?: boolean;
  /** Current boolean of a toggle column. */
  checked?: (row: Row) => boolean;
  /** Custom cell template escape hatch — the row arrives as `$implicit`. */
  cell?: TemplateRef<{ $implicit: Row }>;
}

/**
 * Generic CRUD table (spec generic-crud): columns and formatting by
 * configuration, «Редактировать»/«Удалить» row actions (removal only after
 * `window.confirm`), empty state and list/action errors. Dark pages theme it
 * through the `--grid-*` custom properties (see the bots admin screen).
 */
@Component({
  selector: 'app-crud-grid',
  standalone: true,
  imports: [CommonModule],
  template: `
    @if (error()) {
      <p class="list-error">{{ error() }}</p>
    }

    <table class="entity-table">
      <thead>
        <tr>
          @for (column of columns(); track column.header) {
            <th>{{ column.header }}</th>
          }
          @if (actions()) {
            <th></th>
          }
        </tr>
      </thead>
      <tbody>
        @for (row of rows(); track row.id) {
          <tr>
            @for (column of columns(); track column.header) {
              @if (column.toggle) {
                <td>
                  <input
                    type="checkbox"
                    [checked]="column.checked!(row)"
                    (change)="onToggle(column, row, $event)"
                  />
                </td>
              } @else if (column.cell) {
                <td>
                  <ng-container
                    *ngTemplateOutlet="column.cell; context: { $implicit: row }"
                  />
                </td>
              } @else {
                <td [class.mono]="column.mono">{{ column.value!(row) }}</td>
              }
            }
            @if (actions()) {
              <td class="row-actions">
                @if (canEdit()) {
                  <button type="button" class="link" (click)="edit.emit(row)">
                    Редактировать
                  </button>
                }
                <button
                  type="button"
                  class="link danger"
                  (click)="onRemove(row)"
                >
                  Удалить
                </button>
              </td>
            }
          </tr>
        }
      </tbody>
    </table>
    @if (emptyMessage() && rows().length === 0 && !loading() && !error()) {
      <p class="empty">{{ emptyMessage() }}</p>
    }
    @if (actionError()) {
      <p class="form-error">{{ actionError() }}</p>
    }
  `,
  styles: [
    `
      .entity-table {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 1.5rem;
      }

      .entity-table th,
      .entity-table td {
        padding: 0.5rem 0.75rem;
        border-bottom: 1px solid var(--grid-border, #e2e8f0);
        text-align: left;
      }

      .entity-table th {
        color: var(--grid-header-color, inherit);
      }

      .row-actions {
        display: flex;
        gap: 0.75rem;
      }

      .mono {
        font-family: monospace;
      }

      .link {
        background: none;
        border: none;
        color: var(--grid-link, #0ea5e9);
        cursor: pointer;
        padding: 0;
        font-size: 0.875rem;
      }

      .link.danger {
        color: var(--grid-danger, #dc2626);
      }

      .empty {
        color: var(--grid-muted, #64748b);
      }

      .form-error,
      .list-error {
        color: var(--grid-danger, #dc2626);
        font-size: 0.875rem;
      }
    `,
  ],
})
export class CrudGridComponent<Row extends { id: string }> {
  readonly rows = input.required<Row[]>();
  readonly columns = input.required<CrudGridColumn<Row>[]>();
  /** Shown when the list is empty and no load failed; null hides the line. */
  readonly emptyMessage = input<string | null>(null);
  readonly loading = input(false);
  readonly error = input<string | null>(null);
  /** Failure of the last row action (delete/toggle), under the table. */
  readonly actionError = input<string | null>(null);
  /** Render the trailing actions column (nested lists may be remove-only). */
  readonly actions = input(true);
  /** Show «Редактировать» inside the actions column. */
  readonly canEdit = input(true);
  /** Deletion confirm text; the row is removed only after OK. */
  readonly confirmMessage = input<(row: Row) => string>(
    () => 'Удалить запись?',
  );

  readonly edit = output<Row>();
  readonly remove = output<Row>();
  /** Emitted by a toggle column when the checkbox flips; avoids the native `toggle` event name. */
  readonly toggled = output<{ row: Row; checked: boolean }>();

  onRemove(row: Row): void {
    if (!window.confirm(this.confirmMessage()(row))) {
      return;
    }
    this.remove.emit(row);
  }

  onToggle(column: CrudGridColumn<Row>, row: Row, event: Event): void {
    if (!column.toggle) {
      return;
    }
    const checked = (event.target as HTMLInputElement).checked;
    this.toggled.emit({ row, checked });
  }
}
