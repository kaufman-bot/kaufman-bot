import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TaxiDriversComponent } from './drivers.component';
import type {
  TaxiCarDto,
  TaxiDriverDto,
  TaxiExtraServiceDto,
} from './taxi-catalog.service';
import { TaxiDriversSource, TaxiServicesSource } from './taxi-catalog.service';

const seededDriver = {
  id: 'd1',
  fullName: 'Шофёр Один',
  phone: '+7-900-000-00-01',
  isActive: true,
  cars: [],
} as unknown as TaxiDriverDto;

const seededCar = {
  id: 'c1',
  model: 'Toyota Sienna',
  plate: 'А123ВС',
  color: 'Чёрный',
  seats: 4,
  isActive: true,
  features: [{ id: 'f1', name: 'Детское кресло' }],
} as unknown as TaxiCarDto;

const driverWithCar = {
  id: 'd2',
  fullName: 'Шофёр Два',
  phone: '+7-900-000-00-02',
  isActive: true,
  cars: [seededCar],
} as unknown as TaxiDriverDto;

const makeDriversMock = () => ({
  items: () => [seededDriver, driverWithCar],
  loading: () => false,
  error: () => null,
  load: jest.fn().mockResolvedValue(undefined),
  createDriver: jest.fn().mockResolvedValue(undefined),
  updateDriver: jest.fn().mockResolvedValue(undefined),
  removeDriver: jest.fn().mockResolvedValue(undefined),
  createCar: jest.fn().mockResolvedValue(undefined),
  updateCar: jest.fn().mockResolvedValue(undefined),
  removeCar: jest.fn().mockResolvedValue(undefined),
});

const featureService = {
  id: 'f1',
  name: 'Детское кресло',
  isCarFeature: true,
} as unknown as TaxiExtraServiceDto;

const makeServicesMock = () => ({
  items: () => [featureService],
  loading: () => false,
  error: () => null,
  load: jest.fn().mockResolvedValue(undefined),
});

describe('TaxiDriversComponent', () => {
  let fixture: ComponentFixture<TaxiDriversComponent>;
  let driversMock: ReturnType<typeof makeDriversMock>;

  beforeEach(async () => {
    // jsdom не реализует scrollIntoView — «Изменить» скроллит к форме.
    Element.prototype.scrollIntoView = jest.fn();
    driversMock = makeDriversMock();
    await TestBed.configureTestingModule({
      imports: [TaxiDriversComponent],
      providers: [
        { provide: TaxiDriversSource, useValue: driversMock },
        { provide: TaxiServicesSource, useValue: makeServicesMock() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TaxiDriversComponent);
  });

  /** Flushes pending microtasks (source promise chains) before asserting. */
  const flushPromises = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
  };

  /** Header action buttons of the first driver card (cars list is empty). */
  const headerButtons = (): {
    edit: HTMLButtonElement;
    remove: HTMLButtonElement;
  } => {
    const compiled = fixture.nativeElement as HTMLElement;
    return {
      edit: compiled.querySelector('.card-header .link') as HTMLButtonElement,
      remove: compiled.querySelector(
        '.card-header .link.danger',
      ) as HTMLButtonElement,
    };
  };

  it('renders the driver card with edit/delete buttons in the header', () => {
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.driver-card h2')?.textContent).toContain(
      'Шофёр Один',
    );
    const { edit, remove } = headerButtons();
    expect(edit.textContent).toContain('Изменить');
    expect(remove.textContent).toContain('Удалить');
    expect(driversMock.load).toHaveBeenCalled();
  });

  it('«Изменить» activates edit mode, prefills the bottom form and scrolls to it', async () => {
    fixture.detectChanges();

    headerButtons().edit.click();
    await flushPromises();

    const compiled = fixture.nativeElement as HTMLElement;
    const heading = compiled.querySelector(
      'form.entity-form h3',
    ) as HTMLElement;
    expect(heading.textContent).toContain('Редактировать водителя');
    const fullNameInput = compiled.querySelector(
      'input[data-key="fullName"]',
    ) as HTMLInputElement;
    const phoneInput = compiled.querySelector(
      'input[data-key="phone"]',
    ) as HTMLInputElement;
    const activeInput = compiled.querySelector(
      'input[data-key="isActive"]',
    ) as HTMLInputElement;
    expect(fullNameInput.value).toBe('Шофёр Один');
    expect(phoneInput.value).toBe('+7-900-000-00-01');
    expect(activeInput.checked).toBe(true);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'start',
    });
  });

  it('submits the prefilled form through updateDriver (not createDriver)', async () => {
    fixture.detectChanges();
    headerButtons().edit.click();
    await flushPromises();

    // jsdom не сабмитит форму кликом по кнопке type=submit — сабмитим явно.
    (
      (fixture.nativeElement as HTMLElement).querySelector(
        'form.entity-form',
      ) as HTMLFormElement
    ).requestSubmit();
    await flushPromises();

    expect(driversMock.updateDriver).toHaveBeenCalledWith('d1', {
      fullName: 'Шофёр Один',
      phone: '+7-900-000-00-01',
      isActive: true,
    });
    expect(driversMock.createDriver).not.toHaveBeenCalled();
  });

  it('«Редактировать» on a car row opens the nested form prefilled in edit mode', async () => {
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const card = compiled.querySelectorAll('.driver-card')[1];
    (
      card.querySelector('td.row-actions button.link') as HTMLButtonElement
    ).click();
    await flushPromises();

    const heading = card.querySelector('form.entity-form h3') as HTMLElement;
    expect(heading.textContent).toContain('Редактировать машину');
    const modelInput = card.querySelector(
      'input[data-key="model"]',
    ) as HTMLInputElement;
    const plateInput = card.querySelector(
      'input[data-key="plate"]',
    ) as HTMLInputElement;
    const colorInput = card.querySelector(
      'input[data-key="color"]',
    ) as HTMLInputElement;
    const seatsInput = card.querySelector(
      'input[data-key="seats"]',
    ) as HTMLInputElement;
    expect(modelInput.value).toBe('Toyota Sienna');
    expect(plateInput.value).toBe('А123ВС');
    expect(colorInput.value).toBe('Чёрный');
    expect(seatsInput.value).toBe('4');
    const featureCheckbox = card.querySelector(
      '.feature-list input[type="checkbox"]',
    ) as HTMLInputElement;
    expect(featureCheckbox.checked).toBe(true);
  });

  it('submits the car edit through updateCar (not createCar)', async () => {
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const card = compiled.querySelectorAll('.driver-card')[1];
    (
      card.querySelector('td.row-actions button.link') as HTMLButtonElement
    ).click();
    await flushPromises();

    (card.querySelector('form.entity-form') as HTMLFormElement).requestSubmit();
    await flushPromises();

    expect(driversMock.updateCar).toHaveBeenCalledWith('d2', 'c1', {
      model: 'Toyota Sienna',
      plate: 'А123ВС',
      seats: 4,
      color: 'Чёрный',
      featureServiceIds: ['f1'],
    });
    expect(driversMock.createCar).not.toHaveBeenCalled();
  });

  it('wipes the color with an explicit null when the car edit clears the field', async () => {
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const card = compiled.querySelectorAll('.driver-card')[1];
    (
      card.querySelector('td.row-actions button.link') as HTMLButtonElement
    ).click();
    await flushPromises();

    const colorInput = card.querySelector(
      'input[data-key="color"]',
    ) as HTMLInputElement;
    colorInput.value = '';
    colorInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    (card.querySelector('form.entity-form') as HTMLFormElement).requestSubmit();
    await flushPromises();

    expect(driversMock.updateCar).toHaveBeenCalledWith(
      'd2',
      'c1',
      expect.objectContaining({ color: null }),
    );
  });

  it('deletes a driver only after confirmation', async () => {
    const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(false);
    fixture.detectChanges();

    headerButtons().remove.click();
    expect(confirmSpy).toHaveBeenCalledWith(
      expect.stringContaining('Удалить водителя «Шофёр Один»?'),
    );
    expect(driversMock.removeDriver).not.toHaveBeenCalled();

    confirmSpy.mockReturnValue(true);
    headerButtons().remove.click();
    await flushPromises();

    expect(driversMock.removeDriver).toHaveBeenCalledWith('d1');
    confirmSpy.mockRestore();
  });
});
