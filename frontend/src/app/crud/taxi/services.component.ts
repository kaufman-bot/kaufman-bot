import { Component, OnInit, inject, signal, viewChild } from '@angular/core';
import type { CrudFormField, CrudFormFieldValue } from '../crud-form.component';
import { CrudFormComponent } from '../crud-form.component';
import type { CrudGridColumn } from '../crud-grid.component';
import { CrudGridComponent } from '../crud-grid.component';
import type { TaxiExtraServiceDto } from './taxi-catalog.service';
import { TaxiServicesSource } from './taxi-catalog.service';

/**
 * Admin CRUD of taxi extra services on the generic CRUD stack (spec
 * generic-crud): the grid and the form are pure configuration.
 * `isCarFeature` marks the services that act as car equipment for the
 * auto-assignment.
 */
@Component({
  selector: 'app-taxi-services',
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
      <h1>Услуги</h1>
      <p class="hint">
        «Возможность машины» — услуга требует оснащения (детское кресло и т.п.)
        и участвует в автоподборе машины; остальные просто добавляются к цене.
      </p>
    </header>

    <app-crud-grid
      [rows]="source.items()"
      [loading]="source.loading()"
      [error]="source.error()"
      [actionError]="deleteError()"
      [columns]="columns"
      emptyMessage="Справочник пуст — добавьте первую услугу."
      [confirmMessage]="confirmDelete"
      (edit)="onEdit($event)"
      (remove)="onDelete($event)"
    />

    <app-crud-form
      #form
      [title]="editingId() ? 'Редактировать услугу' : 'Новая услуга'"
      [fields]="fields"
      [editing]="editingId() !== null"
      [error]="formError()"
      [submitting]="submitting()"
      (save)="onSubmit($event)"
      (cancelled)="resetForm()"
    />
  `,
})
export class TaxiServicesComponent implements OnInit {
  readonly source = inject(TaxiServicesSource);

  private readonly form = viewChild.required(CrudFormComponent);
  readonly editingId = signal<string | null>(null);
  readonly submitting = signal(false);
  readonly formError = signal<string | null>(null);
  readonly deleteError = signal<string | null>(null);

  readonly columns: CrudGridColumn<TaxiExtraServiceDto>[] = [
    { header: 'Услуга', value: (item) => item.name },
    {
      header: 'Наценка, ₽',
      value: (item) => String(item.surcharge),
      mono: true,
    },
    {
      header: 'Возможность машины',
      value: (item) => (item.isCarFeature ? '✓' : '—'),
    },
    { header: 'Активна', value: (item) => (item.isActive ? '✓' : '—') },
  ];

  readonly fields: CrudFormField[] = [
    {
      key: 'name',
      label: 'Название',
      type: 'text',
      requiredMessage: 'Введите название услуги',
    },
    {
      key: 'surcharge',
      label: 'Наценка, ₽',
      type: 'number',
      min: 0,
      requiredMessage: 'Введите наценку',
      numberMessage: 'Наценка — целое число ≥ 0',
    },
    {
      key: 'isCarFeature',
      label: 'Возможность машины (влияет на автоподбор)',
      type: 'checkbox',
    },
    {
      key: 'isActive',
      label: 'Активна (видна в визарде)',
      type: 'checkbox',
      initial: true,
    },
  ];

  readonly confirmDelete = (item: TaxiExtraServiceDto): string =>
    `Удалить услугу «${item.name}»?`;

  ngOnInit(): void {
    void this.source.load();
  }

  onSubmit(values: Record<string, CrudFormFieldValue>): void {
    const body = values as unknown as {
      name: string;
      surcharge: number;
      isCarFeature: boolean;
      isActive: boolean;
    };
    const id = this.editingId();

    this.submitting.set(true);
    const operation = id
      ? this.source.updateService(id, body)
      : this.source.createService(body);
    operation
      .then(() => this.resetForm())
      .catch((error: unknown) => {
        this.formError.set(
          error instanceof Error ? error.message : String(error),
        );
      })
      .finally(() => this.submitting.set(false));
  }

  onEdit(item: TaxiExtraServiceDto): void {
    this.editingId.set(item.id);
    this.deleteError.set(null);
    this.formError.set(null);
    this.form().prefill({
      name: item.name,
      surcharge: item.surcharge,
      isCarFeature: item.isCarFeature,
      isActive: item.isActive,
    });
  }

  resetForm(): void {
    this.editingId.set(null);
    this.formError.set(null);
    this.form().resetForm();
  }

  onDelete(item: TaxiExtraServiceDto): void {
    this.deleteError.set(null);
    this.source.removeService(item.id).catch((error: unknown) => {
      this.deleteError.set(
        error instanceof Error ? error.message : String(error),
      );
    });
    if (this.editingId() === item.id) {
      this.resetForm();
    }
  }
}
