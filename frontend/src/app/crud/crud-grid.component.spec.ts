import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { CrudGridColumn } from './crud-grid.component';
import { CrudGridComponent } from './crud-grid.component';

interface GridRow {
  id: string;
  name: string;
  km: number;
  active: boolean;
}

const seededRows: GridRow[] = [
  { id: 'r1', name: 'Москва', km: 0, active: true },
  { id: 'r2', name: 'Тверь', km: 167, active: false },
];

const columns: CrudGridColumn<GridRow>[] = [
  { header: 'Название', value: (row) => row.name },
  { header: 'Км', value: (row) => String(row.km), mono: true },
  { header: 'Активен', toggle: true, checked: (row) => row.active },
];

describe('CrudGridComponent', () => {
  let fixture: ComponentFixture<CrudGridComponent<GridRow>>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CrudGridComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(CrudGridComponent<GridRow>);
    fixture.componentRef.setInput('rows', seededRows);
    fixture.componentRef.setInput('columns', columns);
  });

  it('renders configured columns, values and mono styling', () => {
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const headers = Array.from(compiled.querySelectorAll('th')).map((th) =>
      th.textContent?.trim(),
    );
    expect(headers).toEqual(['Название', 'Км', 'Активен', '']);
    const rows = Array.from(compiled.querySelectorAll('tbody tr')).map(
      (tr) => tr.textContent ?? '',
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('Москва');
    expect(rows[1]).toContain('167');
    const monoCells = compiled.querySelectorAll('td.mono');
    expect(monoCells.length).toBe(2);
    expect(monoCells[1].textContent).toContain('167');
  });

  it('toggle column renders the state and emits the row with it', () => {
    fixture.detectChanges();
    let toggled: { row: GridRow; checked: boolean } | null = null;
    fixture.componentInstance.toggled.subscribe((event) => (toggled = event));

    const compiled = fixture.nativeElement as HTMLElement;
    const checkbox = compiled.querySelector(
      'input[type="checkbox"]',
    ) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    checkbox.click();

    expect(toggled).toEqual({ row: seededRows[0], checked: false });
  });

  it('edit emits the row without any confirmation', () => {
    fixture.detectChanges();
    let edited: GridRow | null = null;
    fixture.componentInstance.edit.subscribe((row) => (edited = row));

    const compiled = fixture.nativeElement as HTMLElement;
    (compiled.querySelector('.link') as HTMLButtonElement).click();

    expect(edited).toEqual(seededRows[0]);
  });

  it('remove asks for confirmation; cancel keeps the row, OK emits it', () => {
    const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(false);
    fixture.componentRef.setInput(
      'confirmMessage',
      (row: GridRow) => `Удалить «${row.name}»?`,
    );
    fixture.detectChanges();
    let removed: GridRow | null = null;
    fixture.componentInstance.remove.subscribe((row) => (removed = row));

    const compiled = fixture.nativeElement as HTMLElement;
    const deleteButton = compiled.querySelector(
      '.link.danger',
    ) as HTMLButtonElement;
    deleteButton.click();
    expect(confirmSpy).toHaveBeenCalledWith('Удалить «Москва»?');
    expect(removed).toBeNull();

    confirmSpy.mockReturnValue(true);
    deleteButton.click();
    expect(removed).toEqual(seededRows[0]);
    confirmSpy.mockRestore();
  });

  it('empty message renders when there are no rows', () => {
    fixture.componentRef.setInput('rows', []);
    fixture.componentRef.setInput('emptyMessage', 'Справочник пуст.');
    fixture.detectChanges();

    const empty = (fixture.nativeElement as HTMLElement).querySelector(
      '.empty',
    );
    expect(empty?.textContent).toContain('Справочник пуст.');
  });

  it('error renders the list error line', () => {
    fixture.componentRef.setInput('error', 'Сервер недоступен');
    fixture.detectChanges();

    const error = (fixture.nativeElement as HTMLElement).querySelector(
      '.list-error',
    );
    expect(error?.textContent).toContain('Сервер недоступен');
  });

  it('canEdit=false hides Редактировать but keeps Удалить', () => {
    fixture.componentRef.setInput('canEdit', false);
    fixture.detectChanges();

    const buttons = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll(
        '.row-actions button',
      ),
    ).map((button) => button.textContent?.trim());
    // Одна строка действий на каждую из двух строк; «Изменить» исчезает.
    expect(buttons).toEqual(['Удалить', 'Удалить']);
  });
});
