import {
  Component,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import type { CrudFormField, CrudFormFieldValue } from '../crud-form.component';
import { CrudFormComponent } from '../crud-form.component';
import type { CrudGridColumn } from '../crud-grid.component';
import { CrudGridComponent } from '../crud-grid.component';
import type { TaxiCarDto, TaxiDriverDto } from './taxi-catalog.service';
import { TaxiDriversSource, TaxiServicesSource } from './taxi-catalog.service';

/** Comma-joined feature names of a car or a dash. */
function carFeaturesLabel(car: TaxiCarDto): string {
  return car.features.map((feature) => feature.name).join(', ') || '—';
}

/**
 * Admin page of taxi drivers with their nested cars on the generic CRUD
 * stack (spec generic-crud): driver cards stay bespoke, the car table and
 * both forms are grid/form configuration. The card header carries the
 * «Изменить»/«Удалить» buttons: «Изменить» prefills the bottom form and
 * scrolls to it. Car rows edit in place: the row «Редактировать» opens the
 * nested car form prefilled the same way. Car-feature services come from
 * the services dictionary (`isCarFeature`).
 */
@Component({
  selector: 'app-taxi-drivers',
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

      .driver-card {
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        padding: 1rem;
        margin-bottom: 1.5rem;
      }

      .driver-card h2 {
        margin: 0;
        font-size: 1.125rem;
      }

      .card-header {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 0.75rem;
      }

      .driver-meta {
        color: #64748b;
        font-size: 0.875rem;
        margin: 0 0 0.75rem;
      }

      .row-actions {
        display: flex;
        gap: 0.75rem;
      }

      .link {
        background: none;
        border: none;
        color: #0ea5e9;
        cursor: pointer;
        padding: 0;
        font-size: 0.875rem;
      }

      .link.danger {
        color: #dc2626;
      }

      .form-error,
      .list-error {
        color: #dc2626;
        font-size: 0.875rem;
      }

      .empty {
        color: #64748b;
      }
    `,
  ],
  template: `
    <header class="page-header">
      <h1>Водители</h1>
      <p class="hint">
        Машины с вместимостью и возможностями-услугами участвуют в
        автоматическом назначении при подтверждении заказа.
      </p>
    </header>

    @if (driversSource.error()) {
      <p class="list-error">{{ driversSource.error() }}</p>
    }

    @for (driver of driversSource.items(); track driver.id) {
      <section class="driver-card">
        <div class="card-header">
          <h2>{{ driver.fullName }}</h2>
          <div class="row-actions">
            <button type="button" class="link" (click)="onDriverEdit(driver)">
              Изменить
            </button>
            <button
              type="button"
              class="link danger"
              (click)="onDriverDelete(driver)"
            >
              Удалить
            </button>
          </div>
        </div>
        <p class="driver-meta">
          {{ driver.phone }} · {{ driver.isActive ? 'активен' : 'скрыт' }} ·
          машин: {{ driver.cars.length }}
        </p>

        <app-crud-grid
          [rows]="driver.cars"
          [columns]="carColumns"
          [actionError]="carDeleteError()"
          emptyMessage="Машин нет — добавьте первую."
          [confirmMessage]="confirmCarDelete"
          (edit)="onCarEdit(driver, $event)"
          (remove)="onCarRemove(driver, $event)"
        />

        <button type="button" class="link" (click)="openCarForm(driver.id)">
          + Добавить машину
        </button>

        @if (carFormDriverId() === driver.id) {
          <app-crud-form
            #carForm
            [title]="editingCarId() ? 'Редактировать машину' : 'Новая машина'"
            [fields]="carFields()"
            [editing]="editingCarId() !== null"
            [error]="carFormError()"
            [submitting]="carSubmitting()"
            (save)="onCarSubmit($event)"
            (cancelled)="closeCarForm()"
          />
        }
      </section>
    }
    @if (
      driversSource.items().length === 0 &&
      !driversSource.loading() &&
      !driversSource.error()
    ) {
      <p class="empty">Водители не заведены — добавьте первого.</p>
    }
    @if (driverDeleteError()) {
      <p class="form-error">{{ driverDeleteError() }}</p>
    }

    <div #driverFormAnchor>
      <app-crud-form
        #driverForm
        [title]="
          editingDriverId() ? 'Редактировать водителя' : 'Новый водитель'
        "
        [fields]="driverFields"
        [editing]="editingDriverId() !== null"
        [error]="driverFormError()"
        [submitting]="driverSubmitting()"
        (save)="onDriverSubmit($event)"
        (cancelled)="resetDriverForm()"
      />
    </div>
  `,
})
export class TaxiDriversComponent implements OnInit {
  readonly driversSource = inject(TaxiDriversSource);
  readonly servicesSource = inject(TaxiServicesSource);

  /** Bottom edit-form anchor the card's «Изменить» button scrolls to. */
  private readonly driverFormAnchor =
    viewChild.required<ElementRef<HTMLElement>>('driverFormAnchor');
  private readonly driverForm =
    viewChild.required<CrudFormComponent>('driverForm');

  /* ----------------------------- driver form ------------------------------ */

  readonly editingDriverId = signal<string | null>(null);
  readonly driverSubmitting = signal(false);
  readonly driverFormError = signal<string | null>(null);
  readonly driverDeleteError = signal<string | null>(null);

  readonly driverFields: CrudFormField[] = [
    {
      key: 'fullName',
      label: 'ФИО',
      type: 'text',
      requiredMessage: 'Введите ФИО',
    },
    {
      key: 'phone',
      label: 'Телефон',
      type: 'text',
      requiredMessage: 'Введите телефон',
    },
    {
      key: 'isActive',
      label: 'Активен (доступен для заказов)',
      type: 'checkbox',
      initial: true,
    },
  ];

  /* ------------------------------ car form -------------------------------- */

  /** The nested car form renders per card, so the query is optional. */
  private readonly carForm = viewChild<CrudFormComponent>('carForm');

  readonly carFormDriverId = signal<string | null>(null);
  readonly editingCarId = signal<string | null>(null);
  readonly carSubmitting = signal(false);
  readonly carFormError = signal<string | null>(null);
  readonly carDeleteError = signal<string | null>(null);

  /**
   * Prefill of the nested car form lands after the render pass — the form
   * may not exist yet when the edit action fires.
   */
  private readonly pendingCarPrefill = signal<Record<
    string,
    CrudFormFieldValue
  > | null>(null);

  constructor() {
    effect(() => {
      const form = this.carForm();
      const values = this.pendingCarPrefill();
      if (form && values) {
        form.prefill(values);
        this.pendingCarPrefill.set(null);
      }
    });
  }

  /** Only the car-feature services make sense as car equipment checkboxes. */
  readonly carFeatures = computed(() =>
    this.servicesSource.items().filter((service) => service.isCarFeature),
  );

  readonly carColumns: CrudGridColumn<TaxiCarDto>[] = [
    { header: 'Модель', value: (car) => car.model },
    { header: 'Госномер', value: (car) => car.plate, mono: true },
    { header: 'Цвет', value: (car) => car.color || '—' },
    { header: 'Мест', value: (car) => String(car.seats) },
    { header: 'Возможности', value: (car) => carFeaturesLabel(car) },
  ];

  readonly confirmCarDelete = (car: TaxiCarDto): string =>
    `Удалить машину «${car.plate}»?`;

  readonly confirmDriverDelete = (driver: TaxiDriverDto): string =>
    `Удалить водителя «${driver.fullName}»? Его машины удалятся вместе с ним.`;

  readonly carFields = computed<CrudFormField[]>(() => {
    const features = this.carFeatures();
    return [
      {
        key: 'model',
        label: 'Модель',
        type: 'text',
        requiredMessage: 'Введите модель',
      },
      {
        key: 'plate',
        label: 'Госномер',
        type: 'text',
        requiredMessage: 'Введите госномер',
      },
      { key: 'color', label: 'Цвет (необязательно)', type: 'text' },
      {
        key: 'seats',
        label: 'Вместимость, мест',
        type: 'number',
        min: 1,
        requiredMessage: 'Введите вместимость',
        numberMessage: 'Вместимость — целое число ≥ 1',
      },
      {
        key: 'featureServiceIds',
        label: 'Возможности машины:',
        type: 'multiselect',
        options: features.map((feature) => ({
          value: feature.id,
          label: feature.name,
        })),
        hint:
          features.length === 0
            ? 'Нет услуг-возможностей — создайте их в разделе «Услуги».'
            : undefined,
      },
    ];
  });

  ngOnInit(): void {
    void this.driversSource.load();
    // Feature checkboxes need the services dictionary.
    void this.servicesSource.load();
  }

  /* ----------------------------- driver CRUD ------------------------------ */

  onDriverSubmit(values: Record<string, CrudFormFieldValue>): void {
    const body = values as unknown as {
      fullName: string;
      phone: string;
      isActive: boolean;
    };
    const id = this.editingDriverId();

    this.driverSubmitting.set(true);
    const operation = id
      ? this.driversSource.updateDriver(id, body)
      : this.driversSource.createDriver(body);
    operation
      .then(() => this.resetDriverForm())
      .catch((error: unknown) => {
        this.driverFormError.set(
          error instanceof Error ? error.message : String(error),
        );
      })
      .finally(() => this.driverSubmitting.set(false));
  }

  onDriverEdit(driver: TaxiDriverDto): void {
    this.editingDriverId.set(driver.id);
    this.driverFormError.set(null);
    this.driverDeleteError.set(null);
    this.driverForm().prefill({
      fullName: driver.fullName,
      phone: driver.phone,
      isActive: driver.isActive,
    });
    // The form sits at the bottom of the page: bring it into view.
    this.driverFormAnchor().nativeElement.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  }

  resetDriverForm(): void {
    this.editingDriverId.set(null);
    this.driverFormError.set(null);
    this.driverForm().resetForm();
  }

  onDriverDelete(driver: TaxiDriverDto): void {
    if (!window.confirm(this.confirmDriverDelete(driver))) {
      return;
    }
    this.driverDeleteError.set(null);
    this.driversSource.removeDriver(driver.id).catch((error: unknown) => {
      this.driverDeleteError.set(
        error instanceof Error ? error.message : String(error),
      );
    });
    if (this.editingDriverId() === driver.id) {
      this.resetDriverForm();
    }
    if (this.carFormDriverId() === driver.id) {
      this.closeCarForm();
    }
  }

  /* ------------------------------- car CRUD ------------------------------- */

  openCarForm(driverId: string): void {
    this.carFormError.set(null);
    if (this.carFormDriverId() === driverId) {
      // Re-opening the create form over a previous edit: wipe the values.
      this.editingCarId.set(null);
      this.carForm()?.resetForm();
      return;
    }
    this.carFormDriverId.set(driverId);
    this.editingCarId.set(null);
    this.pendingCarPrefill.set(null);
  }

  closeCarForm(): void {
    this.carFormDriverId.set(null);
    this.editingCarId.set(null);
    this.pendingCarPrefill.set(null);
  }

  onCarEdit(driver: TaxiDriverDto, car: TaxiCarDto): void {
    this.carFormDriverId.set(driver.id);
    this.editingCarId.set(car.id);
    this.carFormError.set(null);
    this.carDeleteError.set(null);
    this.pendingCarPrefill.set({
      model: car.model,
      plate: car.plate,
      color: car.color ?? '',
      seats: car.seats,
      featureServiceIds: car.features.map((feature) => feature.id),
    });
  }

  onCarSubmit(values: Record<string, CrudFormFieldValue>): void {
    const driverId = this.carFormDriverId();
    if (!driverId) {
      return;
    }

    const { model, plate, seats, color, featureServiceIds } =
      values as unknown as {
        model: string;
        plate: string;
        seats: number;
        color?: string;
        featureServiceIds: string[];
      };
    const carId = this.editingCarId();
    const body = {
      model,
      plate,
      seats,
      featureServiceIds: [...featureServiceIds],
    };

    this.carSubmitting.set(true);
    const operation = carId
      ? this.driversSource.updateCar(driverId, carId, {
          // Edit with the field cleared → wipe the stored color: null is
          // the update DTO's "no color" value.
          ...body,
          color: color || null,
        })
      : this.driversSource.createCar(driverId, {
          ...body,
          ...(color ? { color } : {}),
        });
    operation
      .then(() => this.closeCarForm())
      .catch((error: unknown) => {
        this.carFormError.set(
          error instanceof Error ? error.message : String(error),
        );
      })
      .finally(() => this.carSubmitting.set(false));
  }

  onCarRemove(driver: TaxiDriverDto, car: TaxiCarDto): void {
    this.carDeleteError.set(null);
    this.driversSource.removeCar(driver.id, car.id).catch((error: unknown) => {
      this.carDeleteError.set(
        error instanceof Error ? error.message : String(error),
      );
    });
    if (this.editingCarId() === car.id) {
      this.closeCarForm();
    }
  }
}
