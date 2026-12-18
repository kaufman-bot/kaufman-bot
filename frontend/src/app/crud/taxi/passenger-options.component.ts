import { Component, OnInit, inject, signal, viewChild } from '@angular/core';
import type { CrudFormField, CrudFormFieldValue } from '../crud-form.component';
import { CrudFormComponent } from '../crud-form.component';
import type { CrudGridColumn } from '../crud-grid.component';
import { CrudGridComponent } from '../crud-grid.component';
import type { TaxiPassengerOptionDto } from './taxi-catalog.service';
import { TaxiPassengerOptionsSource } from './taxi-catalog.service';

/**
 * Admin CRUD of passenger-count options on the generic CRUD stack (spec
 * generic-crud): the grid and the form are pure configuration.
 */
@Component({
  selector: 'app-taxi-passenger-options',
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
      <h1>Кол-во человек</h1>
      <p class="hint">
        Варианты количества пассажиров, из которых выбирает визард; по
        максимальному значению подбирается вместимость машины.
      </p>
    </header>

    <app-crud-grid
      [rows]="source.items()"
      [loading]="source.loading()"
      [error]="source.error()"
      [actionError]="deleteError()"
      [columns]="columns"
      emptyMessage="Справочник пуст — добавьте первый вариант."
      [confirmMessage]="confirmDelete"
      (edit)="onEdit($event)"
      (remove)="onDelete($event)"
    />

    <app-crud-form
      #form
      [title]="editingId() ? 'Редактировать вариант' : 'Новый вариант'"
      [fields]="fields"
      [editing]="editingId() !== null"
      [error]="formError()"
      [submitting]="submitting()"
      (save)="onSubmit($event)"
      (cancel)="resetForm()"
    />
  `,
})
export class TaxiPassengerOptionsComponent implements OnInit {
  readonly source = inject(TaxiPassengerOptionsSource);

  private readonly form = viewChild.required(CrudFormComponent);
  readonly editingId = signal<string | null>(null);
  readonly submitting = signal(false);
  readonly formError = signal<string | null>(null);
  readonly deleteError = signal<string | null>(null);

  readonly columns: CrudGridColumn<TaxiPassengerOptionDto>[] = [
    {
      header: 'Пассажиров',
      value: (option) => String(option.count),
      mono: true,
    },
    { header: 'Активен', value: (option) => (option.isActive ? '✓' : '—') },
  ];

  readonly fields: CrudFormField[] = [
    {
      key: 'count',
      label: 'Количество пассажиров',
      type: 'number',
      min: 1,
      requiredMessage: 'Введите количество',
      numberMessage: 'Количество — целое число ≥ 1',
    },
    {
      key: 'isActive',
      label: 'Активен (виден в визарде)',
      type: 'checkbox',
      initial: true,
    },
  ];

  readonly confirmDelete = (option: TaxiPassengerOptionDto): string =>
    `Удалить вариант «${option.count} чел.»?`;

  ngOnInit(): void {
    void this.source.load();
  }

  onSubmit(values: Record<string, CrudFormFieldValue>): void {
    const body = values as unknown as {
      count: number;
      isActive: boolean;
    };
    const id = this.editingId();

    this.submitting.set(true);
    const operation = id
      ? this.source.updatePassengerOption(id, body)
      : this.source.createPassengerOption(body);
    operation
      .then(() => this.resetForm())
      .catch((error: unknown) => {
        this.formError.set(
          error instanceof Error ? error.message : String(error),
        );
      })
      .finally(() => this.submitting.set(false));
  }

  onEdit(option: TaxiPassengerOptionDto): void {
    this.editingId.set(option.id);
    this.deleteError.set(null);
    this.formError.set(null);
    this.form().prefill({
      count: option.count,
      isActive: option.isActive,
    });
  }

  resetForm(): void {
    this.editingId.set(null);
    this.formError.set(null);
    this.form().resetForm();
  }

  onDelete(option: TaxiPassengerOptionDto): void {
    this.deleteError.set(null);
    this.source.removePassengerOption(option.id).catch((error: unknown) => {
      this.deleteError.set(
        error instanceof Error ? error.message : String(error),
      );
    });
    if (this.editingId() === option.id) {
      this.resetForm();
    }
  }
}
