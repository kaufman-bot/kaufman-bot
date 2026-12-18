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
import type { UpdateTaxiDynamicStepRequestDto } from '../../../../../backend/test/generated/client';
import type { CrudFormField, CrudFormFieldValue } from '../crud-form.component';
import { CrudFormComponent } from '../crud-form.component';
import type { CrudGridColumn } from '../crud-grid.component';
import { CrudGridComponent } from '../crud-grid.component';
import type {
  TaxiDynamicOptionDto,
  TaxiDynamicStepDto,
} from './taxi-catalog.service';
import { TaxiDynamicStepsSource } from './taxi-catalog.service';

/** Human label of the car-attribute binding of a step. */
function bindingLabel(step: TaxiDynamicStepDto): string {
  return step.carAttribute === 'color' ? 'цвет машины' : '—';
}

/**
 * Admin page of the dynamic wizard steps (change add-taxi-dynamic-steps) on
 * the generic CRUD stack (spec generic-crud): step cards stay bespoke, the
 * option table and both forms are grid/form configuration. The card header
 * carries «Изменить»/«Удалить» — deletion is hidden for the system SLOT/PAX
 * steps (the API protects them with 409 anyway). A step bound to
 * `carAttribute: color` makes the car assignment filter free cars by the
 * chosen option label; a system PAX step option carries the passenger count.
 */
@Component({
  selector: 'app-taxi-dynamic-steps',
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

      .step-card {
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        padding: 1rem;
        margin-bottom: 1.5rem;
      }

      .step-card h2 {
        margin: 0;
        font-size: 1.125rem;
      }

      .card-header {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 0.75rem;
      }

      .step-meta {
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
      <h1>Шаги визарда</h1>
      <p class="hint">
        Динамические шаги между пунктом назначения и доп. услугами: выбор
        варианта сохраняется в снимке заказа. Шаг с привязкой к цвету
        ограничивает автоподбор машины; системные шаги «Время выезда» и
        «Количество человек» удалить нельзя.
      </p>
    </header>

    @if (stepsSource.error()) {
      <p class="list-error">{{ stepsSource.error() }}</p>
    }

    @for (step of stepsSource.items(); track step.id) {
      <section class="step-card">
        <div class="card-header">
          <h2>{{ step.title }}</h2>
          <div class="row-actions">
            <button type="button" class="link" (click)="onStepEdit(step)">
              Изменить
            </button>
            @if (!step.systemKey) {
              <button
                type="button"
                class="link danger"
                (click)="onStepDelete(step)"
              >
                Удалить
              </button>
            }
          </div>
        </div>
        <p class="step-meta">{{ stepMeta(step) }}</p>

        <app-crud-grid
          [rows]="step.options"
          [columns]="optionColumns(step)"
          [actionError]="optionDeleteError()"
          emptyMessage="Вариантов нет — добавьте первый."
          [confirmMessage]="confirmOptionDelete"
          (edit)="onOptionEdit(step, $event)"
          (remove)="onOptionRemove($event)"
        />

        <button type="button" class="link" (click)="openOptionForm(step.id)">
          + Добавить вариант
        </button>

        @if (optionFormStepId() === step.id) {
          <app-crud-form
            #optionForm
            [title]="
              editingOptionId() ? 'Редактировать вариант' : 'Новый вариант'
            "
            [fields]="optionFields(step)"
            [editing]="editingOptionId() !== null"
            [error]="optionFormError()"
            [submitting]="optionSubmitting()"
            (save)="onOptionSubmit(step, $event)"
            (cancel)="closeOptionForm()"
          />
        }
      </section>
    }
    @if (
      stepsSource.items().length === 0 &&
      !stepsSource.loading() &&
      !stepsSource.error()
    ) {
      <p class="empty">Шаги не заведены — добавьте первый.</p>
    }
    @if (stepDeleteError()) {
      <p class="form-error">{{ stepDeleteError() }}</p>
    }

    <div #stepFormAnchor>
      <app-crud-form
        #stepForm
        [title]="editingStep() ? 'Редактировать шаг' : 'Новый шаг'"
        [fields]="stepFields()"
        [editing]="editingStep() !== null"
        [error]="stepFormError()"
        [submitting]="stepSubmitting()"
        (save)="onStepSubmit($event)"
        (cancel)="resetStepForm()"
      />
    </div>
  `,
})
export class TaxiDynamicStepsComponent implements OnInit {
  readonly stepsSource = inject(TaxiDynamicStepsSource);

  /** Bottom edit-form anchor the card's «Изменить» button scrolls to. */
  private readonly stepFormAnchor =
    viewChild.required<ElementRef<HTMLElement>>('stepFormAnchor');
  private readonly stepForm = viewChild.required<CrudFormComponent>('stepForm');
  /** The nested option form renders per card, so the query is optional. */
  private readonly optionForm = viewChild<CrudFormComponent>('optionForm');

  /* ------------------------------ step form ------------------------------- */

  readonly editingStep = signal<TaxiDynamicStepDto | null>(null);
  readonly stepSubmitting = signal(false);
  readonly stepFormError = signal<string | null>(null);
  readonly stepDeleteError = signal<string | null>(null);

  /**
   * The binding checkbox makes sense for regular steps only — system steps
   * carry their own engine semantics (slot time, passenger count).
   */
  readonly stepFields = computed<CrudFormField[]>(() => {
    const fields: CrudFormField[] = [
      {
        key: 'title',
        label: 'Заголовок шага',
        type: 'text',
        requiredMessage: 'Введите заголовок шага',
      },
      {
        key: 'sortOrder',
        label: 'Порядок',
        type: 'number',
        min: 0,
        requiredMessage: 'Введите порядок',
        numberMessage: 'Порядок — целое число ≥ 0',
      },
    ];
    if (!this.editingStep()?.systemKey) {
      fields.push({
        key: 'carAttribute',
        label: 'Фильтр по цвету машины',
        type: 'checkbox',
        hint: 'Выбранный вариант ограничит подбор машины по цвету',
      });
    }
    fields.push({
      key: 'isActive',
      label: 'Активен (виден в визарде)',
      type: 'checkbox',
      initial: true,
    });
    return fields;
  });

  /* ----------------------------- option form ------------------------------ */

  readonly optionFormStepId = signal<string | null>(null);
  readonly editingOptionId = signal<string | null>(null);
  readonly optionSubmitting = signal(false);
  readonly optionFormError = signal<string | null>(null);
  readonly optionDeleteError = signal<string | null>(null);

  /** Option fields: options of the system PAX step carry the value too. */
  readonly optionFields = (step: TaxiDynamicStepDto): CrudFormField[] => {
    const fields: CrudFormField[] = [
      {
        key: 'label',
        label: 'Подпись варианта',
        type: 'text',
        requiredMessage: 'Введите подпись варианта',
      },
    ];
    if (step.systemKey === 'PAX') {
      fields.push({
        key: 'value',
        label: 'Кол-во человек',
        type: 'number',
        min: 1,
        requiredMessage: 'Введите количество человек',
        numberMessage: 'Количество — целое число ≥ 1',
      });
    }
    fields.push(
      {
        key: 'sortOrder',
        label: 'Порядок',
        type: 'number',
        min: 0,
        requiredMessage: 'Введите порядок',
        numberMessage: 'Порядок — целое число ≥ 0',
      },
      {
        key: 'isActive',
        label: 'Активен (виден в визарде)',
        type: 'checkbox',
        initial: true,
      },
    );
    return fields;
  };

  /**
   * Prefill of the nested option form lands after the render pass — the form
   * may not exist yet when the edit action fires.
   */
  private readonly pendingOptionPrefill = signal<Record<
    string,
    CrudFormFieldValue
  > | null>(null);

  constructor() {
    effect(() => {
      const form = this.optionForm();
      const values = this.pendingOptionPrefill();
      if (form && values) {
        form.prefill(values);
        this.pendingOptionPrefill.set(null);
      }
    });
  }

  readonly optionColumns = (
    step: TaxiDynamicStepDto,
  ): CrudGridColumn<TaxiDynamicOptionDto>[] => {
    const columns: CrudGridColumn<TaxiDynamicOptionDto>[] = [
      { header: 'Подпись', value: (option) => option.label },
    ];
    if (step.systemKey === 'PAX') {
      columns.push({
        header: 'Чел.',
        value: (option) => String(option.value ?? '—'),
        mono: true,
      });
    }
    columns.push(
      {
        header: 'Порядок',
        value: (option) => String(option.sortOrder),
        mono: true,
      },
      { header: 'Активен', value: (option) => (option.isActive ? '✓' : '—') },
    );
    return columns;
  };

  readonly confirmOptionDelete = (option: TaxiDynamicOptionDto): string =>
    `Удалить вариант «${option.label}»? Выбор в черновиках визарда сбросится.`;

  readonly confirmStepDelete = (step: TaxiDynamicStepDto): string =>
    `Удалить шаг «${step.title}»? Его варианты удалятся вместе с ним.`;

  /** Card meta line: system marker, order, activity, binding, option count. */
  stepMeta(step: TaxiDynamicStepDto): string {
    return [
      step.systemKey
        ? `системный шаг (${
            step.systemKey === 'SLOT' ? 'время выезда' : 'кол-во человек'
          })`
        : null,
      `порядок ${step.sortOrder}`,
      step.isActive ? 'активен' : 'скрыт',
      step.systemKey ? null : `привязка: ${bindingLabel(step)}`,
      `вариантов: ${step.options.length}`,
    ]
      .filter((part): part is string => part !== null)
      .join(' · ');
  }

  ngOnInit(): void {
    void this.stepsSource.load();
  }

  /* ------------------------------ step CRUD ------------------------------- */

  onStepSubmit(values: Record<string, CrudFormFieldValue>): void {
    const editing = this.editingStep();
    const { title, sortOrder, isActive } = values as unknown as {
      title: string;
      sortOrder: number;
      isActive: boolean;
    };

    this.stepSubmitting.set(true);
    let operation: Promise<void>;
    if (editing) {
      const body: Record<string, unknown> = { title, sortOrder, isActive };
      if (!editing.systemKey) {
        // Explicit null clears the binding (nullable in the API contract, the
        // generated SDK type drops the null variant).
        body['carAttribute'] = values['carAttribute'] === true ? 'color' : null;
      }
      operation = this.stepsSource.updateStep(
        editing.id,
        body as UpdateTaxiDynamicStepRequestDto,
      );
    } else {
      const body: {
        title: string;
        sortOrder: number;
        isActive: boolean;
        carAttribute?: 'color';
      } = { title, sortOrder, isActive };
      if (values['carAttribute'] === true) {
        body.carAttribute = 'color';
      }
      operation = this.stepsSource.createStep(body);
    }
    operation
      .then(() => this.resetStepForm())
      .catch((error: unknown) => {
        this.stepFormError.set(
          error instanceof Error ? error.message : String(error),
        );
      })
      .finally(() => this.stepSubmitting.set(false));
  }

  onStepEdit(step: TaxiDynamicStepDto): void {
    this.editingStep.set(step);
    this.stepFormError.set(null);
    this.stepDeleteError.set(null);
    const values: Record<string, CrudFormFieldValue> = {
      title: step.title,
      sortOrder: step.sortOrder,
      isActive: step.isActive,
    };
    if (!step.systemKey) {
      values['carAttribute'] = step.carAttribute === 'color';
    }
    this.stepForm().prefill(values);
    // The form sits at the bottom of the page: bring it into view.
    this.stepFormAnchor().nativeElement.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  }

  resetStepForm(): void {
    this.editingStep.set(null);
    this.stepFormError.set(null);
    this.stepForm().resetForm();
  }

  onStepDelete(step: TaxiDynamicStepDto): void {
    if (!window.confirm(this.confirmStepDelete(step))) {
      return;
    }
    this.stepDeleteError.set(null);
    this.stepsSource.removeStep(step.id).catch((error: unknown) => {
      this.stepDeleteError.set(
        error instanceof Error ? error.message : String(error),
      );
    });
    if (this.editingStep()?.id === step.id) {
      this.resetStepForm();
    }
  }

  /* ----------------------------- option CRUD ------------------------------ */

  openOptionForm(stepId: string): void {
    this.optionFormError.set(null);
    if (this.optionFormStepId() === stepId) {
      // Re-opening the create form over a previous edit: wipe the values.
      this.editingOptionId.set(null);
      this.optionForm()?.resetForm();
      return;
    }
    this.optionFormStepId.set(stepId);
    this.editingOptionId.set(null);
    this.pendingOptionPrefill.set(null);
  }

  closeOptionForm(): void {
    this.optionFormStepId.set(null);
    this.editingOptionId.set(null);
    this.pendingOptionPrefill.set(null);
  }

  onOptionEdit(step: TaxiDynamicStepDto, option: TaxiDynamicOptionDto): void {
    this.optionFormStepId.set(step.id);
    this.editingOptionId.set(option.id);
    this.optionFormError.set(null);
    this.optionDeleteError.set(null);
    const values: Record<string, CrudFormFieldValue> = {
      label: option.label,
      sortOrder: option.sortOrder,
      isActive: option.isActive,
    };
    if (step.systemKey === 'PAX') {
      values['value'] = option.value ?? 1;
    }
    this.pendingOptionPrefill.set(values);
  }

  onOptionSubmit(
    step: TaxiDynamicStepDto,
    values: Record<string, CrudFormFieldValue>,
  ): void {
    const { label, sortOrder, isActive } = values as unknown as {
      label: string;
      sortOrder: number;
      isActive: boolean;
    };
    const optionId = this.editingOptionId();
    const body =
      step.systemKey === 'PAX'
        ? { label, value: values['value'] as number, sortOrder, isActive }
        : { label, sortOrder, isActive };

    this.optionSubmitting.set(true);
    const operation = optionId
      ? this.stepsSource.updateOption(optionId, body)
      : this.stepsSource.createOption(step.id, body);
    operation
      .then(() => this.closeOptionForm())
      .catch((error: unknown) => {
        this.optionFormError.set(
          error instanceof Error ? error.message : String(error),
        );
      })
      .finally(() => this.optionSubmitting.set(false));
  }

  onOptionRemove(option: TaxiDynamicOptionDto): void {
    this.optionDeleteError.set(null);
    this.stepsSource.removeOption(option.id).catch((error: unknown) => {
      this.optionDeleteError.set(
        error instanceof Error ? error.message : String(error),
      );
    });
    if (this.editingOptionId() === option.id) {
      this.closeOptionForm();
    }
  }
}
