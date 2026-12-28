import {
  Component,
  computed,
  effect,
  input,
  output,
  signal,
} from '@angular/core';

/**
 * One configured field of the generic CRUD form (spec generic-crud).
 */
export interface CrudFormField {
  /** Field key — also the submit payload key and the input name/data-key. */
  key: string;
  /** Visible label (also the checkbox text unless `checkboxText` overrides). */
  label: string;
  type: 'text' | 'number' | 'checkbox' | 'multiselect' | 'select';
  /** Empty-value message; its presence marks the field as required. */
  requiredMessage?: string;
  /** Required on create only (e.g. the bot token). */
  optionalOnEdit?: boolean;
  /** Whole-number floor for `number` fields. */
  min?: number;
  /** Message for non-integer or under-min numbers. */
  numberMessage?: string;
  /** Pattern for filled text values (e.g. ЧЧ:ММ). */
  pattern?: RegExp;
  patternMessage?: string;
  /** Extra check for a filled value; returns an error message or null. */
  validate?: (value: string | number, editing: boolean) => string | null;
  /** Render a textarea instead of a single-line input. */
  multiline?: boolean;
  /** Native maxlength attribute (browser-level cap). */
  maxLength?: number;
  /** Native inputmode attribute (number fields default to «numeric»). */
  inputMode?: string;
  placeholder?: string;
  /** Checkbox text override (defaults to `label`). */
  checkboxText?: string;
  /** Options of a `multiselect`/`select` field. */
  options?: CrudFormOption[];
  /** Static help line under the control. */
  hint?: string;
  /** Value for new records (defaults: `''` / `false` / `[]`). */
  initial?: CrudFormFieldValue;
}

/** One option of a `multiselect`/`select` field. */
export interface CrudFormOption {
  value: string;
  label: string;
}

export type CrudFormFieldValue = string | number | boolean | string[];

/**
 * Generic CRUD form (spec generic-crud): fields by configuration, inline
 * validation below each control (after touch or a submit attempt), submit
 * blocked while a write is in flight, prefill for editing. Dark pages theme
 * it through the `--form-*` custom properties (see the bots admin screen).
 */
@Component({
  selector: 'app-crud-form',
  standalone: true,
  template: `
    <form class="entity-form" (submit)="onSubmit($event)">
      <h3>{{ title() }}</h3>

      @for (field of fields(); track field.key) {
        @if (field.type === 'checkbox') {
          <label class="inline">
            <input
              type="checkbox"
              [name]="field.key"
              [attr.data-key]="field.key"
              [checked]="booleanValue(field.key)"
              (change)="onCheckbox(field, $event)"
            />
            <span>{{ field.checkboxText ?? field.label }}</span>
          </label>
        } @else if (field.type === 'multiselect') {
          <div class="field">
            <span class="label">{{ field.label }}</span>
            <div class="feature-list">
              @for (option of field.options ?? []; track option.value) {
                <label class="feature">
                  <input
                    type="checkbox"
                    [checked]="hasOption(field.key, option.value)"
                    (change)="toggleOption(field.key, option.value)"
                  />
                  <span>{{ option.label }}</span>
                </label>
              }
            </div>
            @if (field.hint) {
              <p class="hint">{{ field.hint }}</p>
            }
          </div>
        } @else if (field.type === 'select') {
          <div class="field">
            <label class="control">
              <span class="label">
                @if (isRequired(field)) {
                  <span class="req">*</span>
                }
                {{ field.label }}
              </span>
              <select
                [name]="field.key"
                [attr.data-key]="field.key"
                (change)="onInput(field, $event)"
                (blur)="markTouched(field.key)"
                [class.invalid]="showError(field) && errorFor(field) !== null"
              >
                @for (option of field.options ?? []; track option.value) {
                  <option
                    [value]="option.value"
                    [selected]="textValue(field.key) === option.value"
                  >
                    {{ option.label }}
                  </option>
                }
              </select>
            </label>
            @if (field.hint) {
              <p class="hint">{{ field.hint }}</p>
            }
            @if (showError(field) && errorFor(field); as message) {
              <p class="field-error">{{ message }}</p>
            }
          </div>
        } @else {
          <div class="field">
            <label class="control">
              <span class="label">
                @if (isRequired(field)) {
                  <span class="req">*</span>
                }
                {{ field.label }}
              </span>
              @if (field.multiline) {
                <textarea
                  [name]="field.key"
                  [attr.data-key]="field.key"
                  rows="3"
                  [attr.maxlength]="field.maxLength ?? null"
                  [attr.placeholder]="field.placeholder ?? null"
                  [value]="textValue(field.key)"
                  (input)="onInput(field, $event)"
                  (blur)="markTouched(field.key)"
                  [class.invalid]="showError(field) && errorFor(field) !== null"
                ></textarea>
              } @else {
                <input
                  type="text"
                  [name]="field.key"
                  [attr.data-key]="field.key"
                  [attr.inputmode]="
                    field.inputMode ??
                    (field.type === 'number' ? 'numeric' : null)
                  "
                  [attr.maxlength]="field.maxLength ?? null"
                  [attr.placeholder]="field.placeholder ?? null"
                  [value]="textValue(field.key)"
                  (input)="onInput(field, $event)"
                  (blur)="markTouched(field.key)"
                  [class.invalid]="showError(field) && errorFor(field) !== null"
                />
              }
            </label>
            @if (field.hint) {
              <p class="hint">{{ field.hint }}</p>
            }
            @if (showError(field) && errorFor(field); as message) {
              <p class="field-error">{{ message }}</p>
            }
          </div>
        }
      }

      @if (error(); as message) {
        <p class="form-error">{{ message }}</p>
      }

      <div class="form-actions">
        <button type="submit" [disabled]="submitting()">
          {{ submitLabel() }}
        </button>
        @if (editing()) {
          <button type="button" class="link" (click)="cancelled.emit()">
            {{ cancelLabel() }}
          </button>
        }
      </div>

      <ng-content />
    </form>
  `,
  styles: [
    `
      :host {
        display: block;
      }

      .entity-form {
        max-width: var(--form-max-width, 420px);
        border: 1px solid var(--form-border, #e2e8f0);
        border-radius: 8px;
        padding: 1rem 1.25rem;
      }

      .entity-form h3 {
        margin: 0 0 1rem;
        font-size: 1rem;
      }

      .field {
        margin-bottom: 0.75rem;
      }

      .control {
        display: block;
      }

      .label {
        display: block;
        margin-bottom: 0.25rem;
        font-size: 0.875rem;
        color: var(--form-label-color, #334155);
      }

      .req {
        color: var(--form-danger, #dc2626);
      }

      input[type='text'],
      select,
      textarea {
        display: block;
        width: 100%;
        box-sizing: border-box;
        padding: var(--form-control-padding, 0.4rem 0.6rem);
        border: 1px solid var(--form-control-border, #cbd5e1);
        border-radius: var(--form-control-radius, 6px);
        background: var(--form-control-bg, #fff);
        color: var(--form-control-color, #0f172a);
        font: inherit;
      }

      input.invalid,
      select.invalid,
      textarea.invalid {
        border-color: var(--form-danger, #dc2626);
      }

      .inline {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        margin-bottom: 0.75rem;
        font-size: 0.875rem;
      }

      .feature-list {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem 1rem;
      }

      .feature {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        font-size: 0.875rem;
      }

      .field-error,
      .form-error {
        margin: 0.25rem 0 0;
        font-size: 0.875rem;
        color: var(--form-danger, #dc2626);
      }

      .form-error {
        margin: 0 0 0.75rem;
      }

      .hint {
        margin: 0.25rem 0 0;
        font-size: 0.75rem;
        color: var(--form-hint-color, #64748b);
      }

      .form-actions {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        margin-top: 0.75rem;
      }

      button[type='submit'] {
        padding: var(--form-button-padding, 0.45rem 1rem);
        border: 1px solid transparent;
        border-radius: var(--form-control-radius, 6px);
        background: var(--form-button-bg, #0ea5e9);
        color: var(--form-button-color, #fff);
        font-size: 0.875rem;
        cursor: pointer;
      }

      button[type='submit']:disabled {
        opacity: 0.6;
        cursor: default;
      }

      button.link {
        padding: 0;
        border: none;
        background: none;
        color: var(--form-link, #0ea5e9);
        font-size: 0.875rem;
        cursor: pointer;
      }
    `,
  ],
})
export class CrudFormComponent {
  readonly title = input.required<string>();
  readonly fields = input.required<CrudFormField[]>();
  /** Editing an existing row (labels, optional-on-edit, validate hooks). */
  readonly editing = input(false);
  /** Server-side failure of the last submit, above the actions row. */
  readonly error = input<string | null>(null);
  /** Blocks the submit button and swaps its caption while a write runs. */
  readonly submitting = input(false);
  readonly createLabel = input('Добавить');
  readonly editLabel = input('Сохранить');
  /** Button caption while submitting; null keeps the create/edit caption. */
  readonly savingLabel = input<string | null>(null);
  readonly cancelLabel = input('Отменить правку');

  /**
   * Mapped (trimmed/coerced) field values of a valid submit. Deliberately
   * NOT named `submit`: Angular keeps a native DOM listener next to the
   * output binding, so a native submit bubbling from the inner form would
   * deliver the raw event to the page handler a second time.
   */
  readonly save = output<Record<string, CrudFormFieldValue>>();
  /** Emitted when the user aborts editing; avoids the native `cancel` event name. */
  readonly cancelled = output<void>();

  /** True after any submit attempt — pages use it for «кнопка неактивна» hints. */
  readonly submitAttempted = signal(false);
  readonly formValid = computed(() =>
    this.fields().every((field) => this.errorFor(field) === null),
  );
  readonly submitLabel = computed(() => {
    if (this.submitting() && this.savingLabel()) {
      return this.savingLabel();
    }
    return this.editing() ? this.editLabel() : this.createLabel();
  });

  private readonly values = signal<Record<string, CrudFormFieldValue>>({});
  private readonly touched = signal<Record<string, boolean>>({});

  constructor() {
    // Apply per-field defaults (checkbox initial states etc.) once the field
    // config arrives; explicit prefill/resetForm calls win over this.
    effect(() => {
      if (this.fields().length > 0 && Object.keys(this.values()).length === 0) {
        this.values.set(this.defaults());
      }
    });
  }

  // ---- page API -----------------------------------------------------------

  /** Fills the form for editing: defaults, then the given row values. */
  prefill(row: Record<string, CrudFormFieldValue>): void {
    this.values.set(this.defaults());
    this.values.update((current) => ({ ...current, ...row }));
    this.touched.set({});
    this.submitAttempted.set(false);
  }

  /** Clears the form back to the field defaults (new record). */
  resetForm(): void {
    this.values.set(this.defaults());
    this.touched.set({});
    this.submitAttempted.set(false);
  }

  /** Field-level message shows only after a touch or a submit attempt. */
  showError(field: CrudFormField): boolean {
    return this.submitAttempted() || this.touched()[field.key] === true;
  }

  /** Validation message of a field, or null when it is valid. */
  errorFor(field: CrudFormField): string | null {
    if (field.type === 'checkbox' || field.type === 'multiselect') {
      return null;
    }
    const raw = this.values()[field.key];
    const text =
      typeof raw === 'string'
        ? raw
        : raw === undefined || raw === null
          ? ''
          : String(raw);
    const value = text.trim();
    if (field.type === 'number') {
      if (!value) {
        return field.requiredMessage ?? null;
      }
      const parsed = Number(value);
      if (
        !Number.isInteger(parsed) ||
        (field.min !== undefined && parsed < field.min)
      ) {
        return field.numberMessage ?? null;
      }
      return field.validate ? field.validate(parsed, this.editing()) : null;
    }
    if (!value) {
      return field.optionalOnEdit && this.editing()
        ? null
        : (field.requiredMessage ?? null);
    }
    if (field.pattern && !field.pattern.test(value)) {
      return field.patternMessage ?? null;
    }
    return field.validate ? field.validate(value, this.editing()) : null;
  }

  // ---- template -----------------------------------------------------------

  protected textValue(key: string): string {
    const value = this.values()[key];
    return value === undefined || value === null ? '' : String(value);
  }

  protected booleanValue(key: string): boolean {
    return this.values()[key] === true;
  }

  protected hasOption(key: string, option: string): boolean {
    const value = this.values()[key];
    return Array.isArray(value) && value.includes(option);
  }

  protected isRequired(field: CrudFormField): boolean {
    return (
      field.requiredMessage !== undefined &&
      !(field.optionalOnEdit && this.editing())
    );
  }

  protected markTouched(key: string): void {
    if (this.touched()[key]) {
      return;
    }
    this.touched.update((current) => ({ ...current, [key]: true }));
  }

  protected onInput(field: CrudFormField, event: Event): void {
    this.setRaw(field.key, (event.target as HTMLInputElement).value);
  }

  protected onCheckbox(field: CrudFormField, event: Event): void {
    this.setRaw(field.key, (event.target as HTMLInputElement).checked);
  }

  protected toggleOption(key: string, option: string): void {
    this.values.update((current) => {
      const list = Array.isArray(current[key])
        ? (current[key] as string[])
        : [];
      const next = list.includes(option)
        ? list.filter((item) => item !== option)
        : [...list, option];
      return { ...current, [key]: next };
    });
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    this.submitAttempted.set(true);
    if (!this.formValid()) {
      return;
    }
    this.save.emit(this.mappedValues());
  }

  private setRaw(key: string, value: CrudFormFieldValue): void {
    this.values.update((current) => ({ ...current, [key]: value }));
  }

  private defaults(): Record<string, CrudFormFieldValue> {
    const result: Record<string, CrudFormFieldValue> = {};
    for (const field of this.fields()) {
      if (field.initial !== undefined) {
        result[field.key] = field.initial;
      } else if (field.type === 'checkbox') {
        result[field.key] = false;
      } else if (field.type === 'multiselect') {
        result[field.key] = [];
      } else {
        result[field.key] = '';
      }
    }
    return result;
  }

  /** Trim text, coerce numbers and copy arrays — mirrors the old pages. */
  private mappedValues(): Record<string, CrudFormFieldValue> {
    const result: Record<string, CrudFormFieldValue> = {};
    for (const field of this.fields()) {
      const value = this.values()[field.key];
      if (field.type === 'number') {
        result[field.key] = Number(String(value ?? '').trim());
      } else if (field.type === 'checkbox') {
        result[field.key] = value === true;
      } else if (field.type === 'multiselect') {
        result[field.key] = Array.isArray(value) ? [...value] : [];
      } else {
        result[field.key] = String(value ?? '').trim();
      }
    }
    return result;
  }
}
