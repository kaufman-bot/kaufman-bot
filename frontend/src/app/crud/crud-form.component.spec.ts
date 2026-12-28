import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { CrudFormField, CrudFormFieldValue } from './crud-form.component';
import { CrudFormComponent } from './crud-form.component';

const fields: CrudFormField[] = [
  {
    key: 'name',
    label: 'Название',
    type: 'text',
    requiredMessage: 'Введите название',
  },
  {
    key: 'distanceKm',
    label: 'Километраж, км',
    type: 'number',
    min: 0,
    requiredMessage: 'Введите километраж',
    numberMessage: 'Километраж — целое число ≥ 0',
  },
  { key: 'isActive', label: 'Активен', type: 'checkbox', initial: true },
  {
    key: 'featureServiceIds',
    label: 'Возможности',
    type: 'multiselect',
    options: [
      { value: 's1', label: 'Детское кресло' },
      { value: 's2', label: 'Кондиционер' },
    ],
  },
];

describe('CrudFormComponent', () => {
  let fixture: ComponentFixture<CrudFormComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CrudFormComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(CrudFormComponent);
    fixture.componentRef.setInput('title', 'Новый бот');
    fixture.componentRef.setInput('fields', fields);
  });

  const setValue = (key: string, value: string): void => {
    const input = (fixture.nativeElement as HTMLElement).querySelector(
      `[data-key="${key}"]`,
    ) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };

  /** jsdom не сабмитит форму кликом по кнопке type=submit — сабмитим явно. */
  const submitForm = (): void => {
    (
      (fixture.nativeElement as HTMLElement).querySelector(
        'form.entity-form',
      ) as HTMLFormElement
    ).requestSubmit();
    fixture.detectChanges();
  };

  const fieldErrors = (): string[] =>
    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.field-error'),
    ).map((error) => error.textContent ?? '');

  it('valid submit emits mapped values: trim, number, checkbox, array', () => {
    fixture.detectChanges();
    let submitted: Record<string, CrudFormFieldValue> | null = null;
    fixture.componentInstance.save.subscribe((values) => (submitted = values));

    setValue('name', '  Клин  ');
    setValue('distanceKm', '85');
    const seat = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll(
        '.feature-list label',
      ),
    ).find((label) => label.textContent?.includes('Детское кресло'));
    ((seat?.querySelector('input') as HTMLInputElement) ?? null)?.click();
    fixture.detectChanges();

    submitForm();

    expect(submitted).toEqual({
      name: 'Клин',
      distanceKm: 85,
      isActive: true,
      featureServiceIds: ['s1'],
    });
  });

  it('invalid submit emits nothing and shows inline field errors', () => {
    fixture.detectChanges();
    let submitted: Record<string, CrudFormFieldValue> | null = null;
    fixture.componentInstance.save.subscribe((values) => (submitted = values));

    submitForm();

    expect(submitted).toBeNull();
    const errors = fieldErrors().join(' ');
    expect(errors).toContain('Введите название');
    expect(errors).toContain('Введите километраж');
  });

  it('number field rejects non-integer and under-min values', () => {
    fixture.detectChanges();

    setValue('distanceKm', '-5');
    submitForm();
    expect(fieldErrors().join(' ')).toContain('Километраж — целое число ≥ 0');

    setValue('distanceKm', '12.5');
    submitForm();
    expect(fieldErrors().join(' ')).toContain('Километраж — целое число ≥ 0');
  });

  it('select field emits the chosen option and prefills it for editing', () => {
    const selectFields: CrudFormField[] = [
      {
        key: 'pluginType',
        label: 'Тип плагина',
        type: 'select',
        initial: 'CHAT',
        options: [
          { value: 'CHAT', label: 'CHAT — чат-бот' },
          { value: 'AUTH', label: 'AUTH — авторизация' },
        ],
      },
    ];
    fixture.componentRef.setInput('fields', selectFields);
    fixture.detectChanges();
    let submitted: Record<string, CrudFormFieldValue> | null = null;
    fixture.componentInstance.save.subscribe((values) => (submitted = values));

    const select = (fixture.nativeElement as HTMLElement).querySelector(
      'select[data-key="pluginType"]',
    ) as HTMLSelectElement;
    expect(select.value).toBe('CHAT');

    select.value = 'AUTH';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    submitForm();
    expect(submitted).toEqual({ pluginType: 'AUTH' });

    fixture.componentInstance.prefill({ pluginType: 'CHAT' });
    fixture.detectChanges();
    expect(select.value).toBe('CHAT');
  });

  it('prefill fills the controls for editing', () => {
    fixture.detectChanges();
    fixture.componentInstance.prefill({
      name: 'Москва',
      distanceKm: 700,
      isActive: false,
      featureServiceIds: ['s2'],
    });
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(
      (compiled.querySelector('input[data-key="name"]') as HTMLInputElement)
        .value,
    ).toBe('Москва');
    expect(
      (
        compiled.querySelector(
          'input[data-key="distanceKm"]',
        ) as HTMLInputElement
      ).value,
    ).toBe('700');
    expect(
      (compiled.querySelector('input[data-key="isActive"]') as HTMLInputElement)
        .checked,
    ).toBe(false);
    const conditioner = Array.from(
      compiled.querySelectorAll('.feature-list label'),
    ).find((label) => label.textContent?.includes('Кондиционер'));
    expect(
      (conditioner?.querySelector('input') as HTMLInputElement).checked,
    ).toBe(true);
  });

  it('resetForm restores the initial values', () => {
    fixture.detectChanges();
    fixture.componentInstance.prefill({ name: 'Москва', isActive: false });
    fixture.detectChanges();

    fixture.componentInstance.resetForm();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(
      (compiled.querySelector('input[data-key="name"]') as HTMLInputElement)
        .value,
    ).toBe('');
    expect(
      (compiled.querySelector('input[data-key="isActive"]') as HTMLInputElement)
        .checked,
    ).toBe(true);
  });

  it('editing relaxes optionalOnEdit, swaps labels and shows the cancel link', () => {
    const tokenFields: CrudFormField[] = [
      {
        key: 'botToken',
        label: 'Токен',
        type: 'text',
        optionalOnEdit: true,
        requiredMessage: 'Вставьте токен',
      },
    ];
    fixture.componentRef.setInput('fields', tokenFields);
    fixture.componentRef.setInput('editing', true);
    fixture.componentRef.setInput('editLabel', 'Сохранить');
    fixture.detectChanges();

    // Пустой токен в режиме правки валиден — сабмит проходит.
    let submitted: Record<string, CrudFormFieldValue> | null = null;
    fixture.componentInstance.save.subscribe((values) => (submitted = values));
    submitForm();
    expect(submitted).toEqual({ botToken: '' });
    expect(fieldErrors()).toEqual([]);

    const compiled = fixture.nativeElement as HTMLElement;
    expect(
      compiled.querySelector('button[type="submit"]')?.textContent,
    ).toContain('Сохранить');
    expect(compiled.querySelector('button.link')?.textContent).toContain(
      'Отменить правку',
    );
  });

  it('submitting blocks the button and swaps the caption when savingLabel is set', () => {
    fixture.componentRef.setInput('submitting', true);
    fixture.componentRef.setInput('savingLabel', 'Сохранение…');
    fixture.detectChanges();

    const button = (fixture.nativeElement as HTMLElement).querySelector(
      'button[type="submit"]',
    ) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.textContent).toContain('Сохранение…');
  });
});
