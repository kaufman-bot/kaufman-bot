import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TaxiApiError } from '../sdk-error';
import { TaxiCitiesComponent } from './cities.component';
import { TaxiCitiesSource } from './taxi-catalog.service';

const seededCities = [
  { id: 'c1', name: 'Москва', distanceKm: 0, isActive: true, sortOrder: 0 },
  { id: 'c2', name: 'Тверь', distanceKm: 167, isActive: true, sortOrder: 1 },
];

const makeSourceMock = () => ({
  items: () => seededCities,
  loading: () => false,
  error: () => null,
  load: jest.fn().mockResolvedValue(undefined),
  createCity: jest.fn().mockResolvedValue(undefined),
  updateCity: jest.fn().mockResolvedValue(undefined),
  removeCity: jest.fn().mockResolvedValue(undefined),
});

describe('TaxiCitiesComponent', () => {
  let fixture: ComponentFixture<TaxiCitiesComponent>;
  let sourceMock: ReturnType<typeof makeSourceMock>;

  beforeEach(async () => {
    sourceMock = makeSourceMock();
    await TestBed.configureTestingModule({
      imports: [TaxiCitiesComponent],
      providers: [{ provide: TaxiCitiesSource, useValue: sourceMock }],
    }).compileComponents();

    fixture = TestBed.createComponent(TaxiCitiesComponent);
  });

  /** Flushes pending microtasks (source promise chains) before asserting. */
  const flushPromises = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
  };

  const fillForm = async (name: string, distanceKm: string): Promise<void> => {
    await fixture.whenStable();

    const compiled = fixture.nativeElement as HTMLElement;
    const nameInput = compiled.querySelector(
      'input[data-key="name"]',
    ) as HTMLInputElement;
    nameInput.value = name;
    nameInput.dispatchEvent(new Event('input'));
    const distanceInput = compiled.querySelector(
      'input[data-key="distanceKm"]',
    ) as HTMLInputElement;
    distanceInput.value = distanceKm;
    distanceInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };

  /** jsdom не сабмитит форму кликом по кнопке type=submit — сабмитим явно. */
  const submitForm = (): void => {
    const compiled = fixture.nativeElement as HTMLElement;
    (
      compiled.querySelector('form.entity-form') as HTMLFormElement
    ).requestSubmit();
  };

  it('renders the city rows from the source', () => {
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const rows = Array.from(
      compiled.querySelectorAll('.entity-table tbody tr'),
    ).map((row) => row.textContent ?? '');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('Москва');
    expect(rows[0]).toContain('0');
    expect(rows[1]).toContain('Тверь');
    expect(rows[1]).toContain('167');
    expect(sourceMock.load).toHaveBeenCalled();
  });

  it('adds a city through the source on submit', async () => {
    fixture.detectChanges();
    await fillForm('Клин', '85');

    submitForm();
    await flushPromises();

    expect(sourceMock.createCity).toHaveBeenCalledWith({
      name: 'Клин',
      distanceKm: 85,
      isActive: true,
    });
    // Reload after create — ответственность источника; mock его не эмулирует,
    // поэтому здесь ровно один вызов (начальная загрузка из ngOnInit).
    expect(sourceMock.load).toHaveBeenCalledTimes(1);
  });

  it('shows the duplicate-city error returned by the API', async () => {
    sourceMock.createCity.mockRejectedValueOnce(
      new TaxiApiError('Город «Клин» уже существует'),
    );
    fixture.detectChanges();
    await fillForm('Клин', '85');

    submitForm();
    await flushPromises();

    const compiled = fixture.nativeElement as HTMLElement;
    const error = compiled.querySelector('.form-error');
    expect(error?.textContent).toContain('Город «Клин» уже существует');
  });

  it('deletes a city only after confirmation', async () => {
    const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(false);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const deleteButton = compiled.querySelector(
      '.link.danger',
    ) as HTMLButtonElement;
    deleteButton.click();

    expect(confirmSpy).toHaveBeenCalledWith(
      expect.stringContaining('Удалить город «Москва»?'),
    );
    expect(sourceMock.removeCity).not.toHaveBeenCalled();

    confirmSpy.mockReturnValue(true);
    deleteButton.click();
    await flushPromises();

    expect(sourceMock.removeCity).toHaveBeenCalledWith('c1');
    confirmSpy.mockRestore();
  });
});
