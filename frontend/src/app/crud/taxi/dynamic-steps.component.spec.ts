import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TaxiApiError } from '../sdk-error';
import { TaxiDynamicStepsComponent } from './dynamic-steps.component';
import type { TaxiDynamicStepDto } from './taxi-catalog.service';
import { TaxiDynamicStepsSource } from './taxi-catalog.service';

const seededSteps: TaxiDynamicStepDto[] = [
  {
    id: 'ds-slot',
    title: 'Время выезда',
    systemKey: 'SLOT',
    affectsCarMatching: false,
    isActive: true,
    sortOrder: 10,
    options: [
      {
        id: 'opt-1',
        label: '08:00',
        value: null,
        isActive: true,
        sortOrder: 0,
      },
      {
        id: 'opt-2',
        label: '12:00',
        value: null,
        isActive: true,
        sortOrder: 1,
      },
    ],
  },
  {
    id: 'ds-pax',
    title: 'Количество человек',
    systemKey: 'PAX',
    affectsCarMatching: false,
    isActive: true,
    sortOrder: 20,
    options: [
      { id: 'opt-3', label: '1', value: 1, isActive: true, sortOrder: 0 },
      { id: 'opt-4', label: '2', value: 2, isActive: true, sortOrder: 1 },
    ],
  },
  {
    id: 'ds-color',
    title: 'Выбор цвета машины',
    affectsCarMatching: true,
    isActive: true,
    sortOrder: 30,
    options: [
      {
        id: 'opt-5',
        label: 'белый',
        value: null,
        isActive: true,
        sortOrder: 0,
      },
      {
        id: 'opt-6',
        label: 'чёрный',
        value: null,
        isActive: true,
        sortOrder: 1,
      },
    ],
  },
];

const makeSourceMock = () => ({
  items: () => seededSteps,
  loading: () => false,
  error: () => null,
  load: jest.fn().mockResolvedValue(undefined),
  createStep: jest.fn().mockResolvedValue(undefined),
  updateStep: jest.fn().mockResolvedValue(undefined),
  removeStep: jest.fn().mockResolvedValue(undefined),
  createOption: jest.fn().mockResolvedValue(undefined),
  updateOption: jest.fn().mockResolvedValue(undefined),
  removeOption: jest.fn().mockResolvedValue(undefined),
});

describe('TaxiDynamicStepsComponent', () => {
  let fixture: ComponentFixture<TaxiDynamicStepsComponent>;
  let sourceMock: ReturnType<typeof makeSourceMock>;

  beforeEach(async () => {
    // jsdom не реализует scrollIntoView — «Изменить» скроллит к форме.
    Element.prototype.scrollIntoView = jest.fn();
    sourceMock = makeSourceMock();
    await TestBed.configureTestingModule({
      imports: [TaxiDynamicStepsComponent],
      providers: [{ provide: TaxiDynamicStepsSource, useValue: sourceMock }],
    }).compileComponents();

    fixture = TestBed.createComponent(TaxiDynamicStepsComponent);
  });

  /** Flushes pending microtasks (source promise chains, effects). */
  const flushPromises = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
  };

  const fillStepForm = async (
    title: string,
    sortOrder: string,
  ): Promise<void> => {
    await fixture.whenStable();

    const compiled = fixture.nativeElement as HTMLElement;
    const titleInput = compiled.querySelector(
      'input[data-key="title"]',
    ) as HTMLInputElement;
    titleInput.value = title;
    titleInput.dispatchEvent(new Event('input'));
    const orderInput = compiled.querySelector(
      'input[data-key="sortOrder"]',
    ) as HTMLInputElement;
    orderInput.value = sortOrder;
    orderInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };

  /** jsdom не сабмитит форму кликом по кнопке type=submit — сабмитим явно. */
  const submitForm = (): void => {
    const compiled = fixture.nativeElement as HTMLElement;
    (
      compiled.querySelector('form.entity-form') as HTMLFormElement
    ).requestSubmit();
  };

  it('renders the step cards with their options and hides deletion for system steps', () => {
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const cards = Array.from(compiled.querySelectorAll('.step-card'));
    expect(cards).toHaveLength(3);

    expect(cards[0].querySelector('h2')?.textContent).toContain('Время выезда');
    expect(cards[0].textContent).toContain('системный шаг (время выезда)');
    expect(cards[0].textContent).toContain('вариантов: 2');
    const slotRows = Array.from(
      cards[0].querySelectorAll('.entity-table tbody tr'),
    ).map((row) => row.textContent ?? '');
    expect(slotRows[0]).toContain('08:00');

    // Системный шаг PAX показывает значение варианта (кол-во человек).
    const paxRows = Array.from(
      cards[1].querySelectorAll('.entity-table tbody tr'),
    ).map((row) => row.textContent ?? '');
    expect(paxRows[1]).toContain('2');

    // Кнопка удаления шага есть только у обычного шага.
    expect(cards[0].querySelector('.card-header .link.danger')).toBeNull();
    expect(cards[1].querySelector('.card-header .link.danger')).toBeNull();
    expect(cards[2].querySelector('.card-header .link.danger')).not.toBeNull();
    expect(cards[2].textContent).toContain('влияет на подбор');
    expect(sourceMock.load).toHaveBeenCalled();
  });

  it('adds a step through the source on submit', async () => {
    fixture.detectChanges();
    await fillStepForm('Курьерская доставка', '15');

    submitForm();
    await flushPromises();

    expect(sourceMock.createStep).toHaveBeenCalledWith({
      title: 'Курьерская доставка',
      sortOrder: 15,
      isActive: true,
      affectsCarMatching: false,
    });
    // Reload after create — ответственность источника; mock его не эмулирует,
    // поэтому здесь ровно один вызов (начальная загрузка из ngOnInit).
    expect(sourceMock.load).toHaveBeenCalledTimes(1);
  });

  it('sends the matching flag when the checkbox is set', async () => {
    fixture.detectChanges();
    await fillStepForm('Выбор трансляции', '25');

    const compiled = fixture.nativeElement as HTMLElement;
    const flag = compiled.querySelector(
      'input[data-key="affectsCarMatching"]',
    ) as HTMLInputElement;
    flag.click();
    fixture.detectChanges();

    submitForm();
    await flushPromises();

    expect(sourceMock.createStep).toHaveBeenCalledWith({
      title: 'Выбор трансляции',
      sortOrder: 25,
      isActive: true,
      affectsCarMatching: true,
    });
  });

  it('shows the API error returned by the backend', async () => {
    sourceMock.createStep.mockRejectedValueOnce(
      new TaxiApiError('Заголовок шага не может быть пустым'),
    );
    fixture.detectChanges();
    await fillStepForm('X', '5');

    submitForm();
    await flushPromises();

    const compiled = fixture.nativeElement as HTMLElement;
    const error = compiled.querySelector('.form-error');
    expect(error?.textContent).toContain('Заголовок шага не может быть пустым');
  });

  it('deletes a regular step only after confirmation', async () => {
    const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(false);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const cards = Array.from(compiled.querySelectorAll('.step-card'));
    const deleteButton = cards[2].querySelector(
      '.card-header .link.danger',
    ) as HTMLButtonElement;
    deleteButton.click();

    expect(confirmSpy).toHaveBeenCalledWith(
      expect.stringContaining('Удалить шаг «Выбор цвета машины»?'),
    );
    expect(sourceMock.removeStep).not.toHaveBeenCalled();

    confirmSpy.mockReturnValue(true);
    deleteButton.click();
    await flushPromises();

    expect(sourceMock.removeStep).toHaveBeenCalledWith('ds-color');
    confirmSpy.mockRestore();
  });

  it('edits a system PAX option through the source with its value', async () => {
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const paxCard = compiled.querySelectorAll('.step-card')[1];
    (
      paxCard.querySelector(
        '.entity-table tbody tr:first-child .link',
      ) as HTMLButtonElement
    ).click();
    await flushPromises();

    // Форма открылась с предзаполнением варианта «1» (value 1).
    const labelInput = compiled.querySelector(
      'input[data-key="label"]',
    ) as HTMLInputElement;
    expect(labelInput.value).toBe('1');
    const valueInput = compiled.querySelector(
      'input[data-key="value"]',
    ) as HTMLInputElement;
    expect(valueInput.value).toBe('1');

    labelInput.value = 'Один';
    labelInput.dispatchEvent(new Event('input'));
    valueInput.value = '2';
    valueInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    submitForm();
    await flushPromises();

    expect(sourceMock.updateOption).toHaveBeenCalledWith('opt-3', {
      label: 'Один',
      value: 2,
      sortOrder: 0,
      isActive: true,
    });
  });

  it('clears the matching flag on step update', async () => {
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const cards = Array.from(compiled.querySelectorAll('.step-card'));
    (cards[2].querySelector('.card-header .link') as HTMLButtonElement).click();
    await flushPromises();

    // Форма предзаполнена шагом с включённым флагом подбора.
    const flag = compiled.querySelector(
      'input[data-key="affectsCarMatching"]',
    ) as HTMLInputElement;
    expect(flag.checked).toBe(true);

    flag.click();
    fixture.detectChanges();

    submitForm();
    await flushPromises();

    expect(sourceMock.updateStep).toHaveBeenCalledWith('ds-color', {
      title: 'Выбор цвета машины',
      sortOrder: 30,
      isActive: true,
      affectsCarMatching: false,
    });
  });
});
