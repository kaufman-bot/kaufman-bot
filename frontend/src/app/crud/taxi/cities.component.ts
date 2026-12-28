import { Component, OnInit, inject, signal, viewChild } from '@angular/core';
import type { CrudFormField, CrudFormFieldValue } from '../crud-form.component';
import { CrudFormComponent } from '../crud-form.component';
import type { CrudGridColumn } from '../crud-grid.component';
import { CrudGridComponent } from '../crud-grid.component';
import type { TaxiCityDto } from './taxi-catalog.service';
import { TaxiCitiesSource } from './taxi-catalog.service';

/**
 * Admin CRUD of taxi cities on the generic CRUD stack (spec generic-crud):
 * the grid and the form are pure configuration. 400/409 API failures surface
 * as human-readable `TaxiApiError` messages near the form.
 */
@Component({
  selector: 'app-taxi-cities',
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
      <h1>Города</h1>
      <p class="hint">
        Километраж — отметка вдоль маршрута от первого пункта; по ней строится
        матрица цен.
      </p>
    </header>

    <app-crud-grid
      [rows]="source.items()"
      [loading]="source.loading()"
      [error]="source.error()"
      [actionError]="deleteError()"
      [columns]="columns"
      emptyMessage="Справочник пуст — добавьте первый город."
      [confirmMessage]="confirmDelete"
      (edit)="onEdit($event)"
      (remove)="onDelete($event)"
    />

    <app-crud-form
      #form
      [title]="editingId() ? 'Редактировать город' : 'Новый город'"
      [fields]="fields"
      [editing]="editingId() !== null"
      [error]="formError()"
      [submitting]="submitting()"
      (save)="onSubmit($event)"
      (cancelled)="resetForm()"
    />
  `,
})
export class TaxiCitiesComponent implements OnInit {
  readonly source = inject(TaxiCitiesSource);

  private readonly form = viewChild.required(CrudFormComponent);
  readonly editingId = signal<string | null>(null);
  readonly submitting = signal(false);
  readonly formError = signal<string | null>(null);
  readonly deleteError = signal<string | null>(null);

  readonly columns: CrudGridColumn<TaxiCityDto>[] = [
    { header: 'Название', value: (city) => city.name },
    {
      header: 'Км от первой точки',
      value: (city) => String(city.distanceKm),
      mono: true,
    },
    { header: 'Активен', value: (city) => (city.isActive ? '✓' : '—') },
  ];

  readonly fields: CrudFormField[] = [
    {
      key: 'name',
      label: 'Название',
      type: 'text',
      requiredMessage: 'Введите название города',
    },
    {
      key: 'distanceKm',
      label: 'Километраж, км',
      type: 'number',
      min: 0,
      requiredMessage: 'Введите километраж',
      numberMessage: 'Километраж — целое число ≥ 0',
    },
    {
      key: 'isActive',
      label: 'Активен (виден в визарде)',
      type: 'checkbox',
      initial: true,
    },
  ];

  readonly confirmDelete = (city: TaxiCityDto): string =>
    `Удалить город «${city.name}»? Цены пар с ним удалятся, ` +
    `черновики визарда сбросятся.`;

  ngOnInit(): void {
    void this.source.load();
  }

  onSubmit(values: Record<string, CrudFormFieldValue>): void {
    const body = values as unknown as {
      name: string;
      distanceKm: number;
      isActive: boolean;
    };
    const id = this.editingId();

    this.submitting.set(true);
    const operation = id
      ? this.source.updateCity(id, body)
      : this.source.createCity(body);
    operation
      .then(() => this.resetForm())
      .catch((error: unknown) => {
        this.formError.set(
          error instanceof Error ? error.message : String(error),
        );
      })
      .finally(() => this.submitting.set(false));
  }

  onEdit(city: TaxiCityDto): void {
    this.editingId.set(city.id);
    this.deleteError.set(null);
    this.formError.set(null);
    this.form().prefill({
      name: city.name,
      distanceKm: city.distanceKm,
      isActive: city.isActive,
    });
  }

  resetForm(): void {
    this.editingId.set(null);
    this.formError.set(null);
    this.form().resetForm();
  }

  onDelete(city: TaxiCityDto): void {
    this.deleteError.set(null);
    this.source.removeCity(city.id).catch((error: unknown) => {
      this.deleteError.set(
        error instanceof Error ? error.message : String(error),
      );
    });
    if (this.editingId() === city.id) {
      this.resetForm();
    }
  }
}
