import { Component, OnInit, inject, signal, viewChild } from '@angular/core';
import type { CrudFormField, CrudFormFieldValue } from '../crud-form.component';
import { CrudFormComponent } from '../crud-form.component';
import type { CrudGridColumn } from '../crud-grid.component';
import { CrudGridComponent } from '../crud-grid.component';
import type { TaxiDepartureSlotDto } from './taxi-catalog.service';
import { TaxiSlotsSource } from './taxi-catalog.service';

/** Same `HH:MM` rule the backend enforces for departure slots. */
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Admin CRUD of daily departure slots on the generic CRUD stack (spec
 * generic-crud): the grid and the form are pure configuration.
 */
@Component({
  selector: 'app-taxi-departure-slots',
  standalone: true,
  imports: [CrudGridComponent, CrudFormComponent],
  styles: [
    `
      .page-header {
        margin-bottom: 1rem;
      }

      .hint {
        color: #64748b;
        font-size: 0.875rem;
        margin: 0.25rem 0 0;
      }
    `,
  ],
  template: `
    <header class="page-header">
      <h1>Слоты выезда</h1>
      <p class="hint">
        Ежедневные времена выезда в формате ЧЧ:ММ (календарные даты не
        поддерживаются).
      </p>
    </header>

    <app-crud-grid
      [rows]="source.items()"
      [loading]="source.loading()"
      [error]="source.error()"
      [actionError]="deleteError()"
      [columns]="columns"
      emptyMessage="Справочник пуст — добавьте первый слот."
      [confirmMessage]="confirmDelete"
      (edit)="onEdit($event)"
      (remove)="onDelete($event)"
    />

    <app-crud-form
      #form
      [title]="editingId() ? 'Редактировать слот' : 'Новый слот'"
      [fields]="fields"
      [editing]="editingId() !== null"
      [error]="formError()"
      [submitting]="submitting()"
      (save)="onSubmit($event)"
      (cancel)="resetForm()"
    />
  `,
})
export class TaxiDepartureSlotsComponent implements OnInit {
  readonly source = inject(TaxiSlotsSource);

  private readonly form = viewChild.required(CrudFormComponent);
  readonly editingId = signal<string | null>(null);
  readonly submitting = signal(false);
  readonly formError = signal<string | null>(null);
  readonly deleteError = signal<string | null>(null);

  readonly columns: CrudGridColumn<TaxiDepartureSlotDto>[] = [
    { header: 'Время', value: (slot) => slot.time, mono: true },
    { header: 'Активен', value: (slot) => (slot.isActive ? '✓' : '—') },
  ];

  readonly fields: CrudFormField[] = [
    {
      key: 'time',
      label: 'Время (ЧЧ:ММ)',
      type: 'text',
      placeholder: '08:00',
      requiredMessage: 'Введите время',
      pattern: TIME_PATTERN,
      patternMessage: 'Время — в формате ЧЧ:ММ',
    },
    {
      key: 'isActive',
      label: 'Активен (виден в визарде)',
      type: 'checkbox',
      initial: true,
    },
  ];

  readonly confirmDelete = (slot: TaxiDepartureSlotDto): string =>
    `Удалить слот «${slot.time}»?`;

  ngOnInit(): void {
    void this.source.load();
  }

  onSubmit(values: Record<string, CrudFormFieldValue>): void {
    const body = values as unknown as {
      time: string;
      isActive: boolean;
    };
    const id = this.editingId();

    this.submitting.set(true);
    const operation = id
      ? this.source.updateSlot(id, body)
      : this.source.createSlot(body);
    operation
      .then(() => this.resetForm())
      .catch((error: unknown) => {
        this.formError.set(
          error instanceof Error ? error.message : String(error),
        );
      })
      .finally(() => this.submitting.set(false));
  }

  onEdit(slot: TaxiDepartureSlotDto): void {
    this.editingId.set(slot.id);
    this.deleteError.set(null);
    this.formError.set(null);
    this.form().prefill({
      time: slot.time,
      isActive: slot.isActive,
    });
  }

  resetForm(): void {
    this.editingId.set(null);
    this.formError.set(null);
    this.form().resetForm();
  }

  onDelete(slot: TaxiDepartureSlotDto): void {
    this.deleteError.set(null);
    this.source.removeSlot(slot.id).catch((error: unknown) => {
      this.deleteError.set(
        error instanceof Error ? error.message : String(error),
      );
    });
    if (this.editingId() === slot.id) {
      this.resetForm();
    }
  }
}
