import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import {
  AdminUser,
  TelegramBot,
  TelegramBotsAdminService,
} from '../telegram-bots-admin.service';
import { TelegramBotsAdminComponent } from './telegram-bots-admin.component';

const BOTS_ENDPOINT = '/api/v1/telegram/bots';
const USERS_ENDPOINT = '/api/v1/admin/users';
const TARGET_ENDPOINT = '/api/v1/admin/users/u-1/telegram-target';

function makeBot(
  id: string,
  name: string,
  overrides: Partial<TelegramBot> = {},
): TelegramBot {
  return {
    id,
    name,
    botToken: '123:abc',
    botUsername: `${id}_bot`,
    isActive: true,
    pluginType: 'CHAT',
    isLoginActive: false,
    settings: null,
    ownerId: 'admin-1',
    createdAt: '2026-11-10T00:00:00.000Z',
    updatedAt: '2026-11-10T00:00:00.000Z',
    ...overrides,
  };
}

function makeUser(telegramBotId: string | null): AdminUser {
  return {
    id: 'u-1',
    email: 'user1@kaufman.bot',
    role: 'USER',
    isActive: true,
    telegramBotId,
  };
}

describe('TelegramBotsAdminComponent — bot assignment row', () => {
  let fixture: ComponentFixture<TelegramBotsAdminComponent>;
  let httpMock: HttpTestingController;

  /** Loads the table with the given bots and a single user row. */
  async function hydrate(telegramBotId: string | null): Promise<void> {
    fixture.detectChanges(); // ngOnInit → botsSource.load() + fetchUsers()

    httpMock
      .expectOne(BOTS_ENDPOINT)
      .flush([makeBot('bot-1', 'Support bot'), makeBot('bot-2', 'Ops bot')]);
    httpMock
      .expectOne(USERS_ENDPOINT)
      .flush({ items: [makeUser(telegramBotId)] });

    // Список ботов идёт через источник (CrudDataSource): items обновляются
    // микротаской после flush — даём промис-цепочке выполниться.
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
  }

  function compiled(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function botSelect(): HTMLSelectElement {
    // The template binds `name` as a property, so it is not present as an
    // attribute — address the row's select structurally instead.
    return compiled().querySelector(
      '.users-table tbody tr select',
    ) as HTMLSelectElement;
  }

  function applyButton(): HTMLButtonElement {
    const button = Array.from(compiled().querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Назначить'),
    );
    return button as HTMLButtonElement;
  }

  function rowText(): string {
    return compiled().querySelector('.users-table')?.textContent ?? '';
  }

  function pickBot(value: string): void {
    const select = botSelect();
    select.value = value;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FormsModule, TelegramBotsAdminComponent],
      providers: [
        TelegramBotsAdminService,
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TelegramBotsAdminComponent);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should create', () => {
    expect(fixture.componentInstance).toBeTruthy();
    httpMock.verify();
  });

  it('renders the already assigned bot in the row on first load', async () => {
    await hydrate('bot-1');

    expect(botSelect().value).toBe('bot-1');
    expect(botSelect().selectedOptions[0]?.textContent?.trim()).toBe(
      'Support bot',
    );
  });

  it('renders the mock server option when no bot is assigned', async () => {
    await hydrate(null);

    expect(botSelect().value).toBe('');
    expect(botSelect().selectedOptions[0]?.textContent?.trim()).toBe(
      'Мок-сервер',
    );
  });

  it('labels the column «Телеграм бот» instead of «Цель»', async () => {
    await hydrate(null);

    const headers = Array.from(
      compiled().querySelectorAll('.users-table th'),
    ).map((th) => th.textContent?.trim());

    expect(headers).toContain('Телеграм бот');
    expect(headers).not.toContain('Цель');
  });

  it('does not show any "unchanged" hint on a freshly loaded table', async () => {
    await hydrate(null);

    expect(rowText()).not.toContain('не изменён');
  });

  it('enables «Назначить» only after the selection differs from the saved bot', async () => {
    await hydrate(null);

    expect(applyButton().disabled).toBe(true);

    pickBot('bot-1');

    expect(applyButton().disabled).toBe(false);
  });

  it('keeps «Сохранение…» visible while the request is in flight', async () => {
    await hydrate(null);
    pickBot('bot-1');
    applyButton().click();
    fixture.detectChanges();

    expect(rowText()).toContain('Сохранение…');

    httpMock.expectOne(TARGET_ENDPOINT).flush(null);
    fixture.detectChanges();
    expect(rowText()).not.toContain('Сохранение…');
  });

  it('sends the chosen bot id in the PUT body', async () => {
    await hydrate(null);
    pickBot('bot-1');
    applyButton().click();

    const request = httpMock.expectOne(TARGET_ENDPOINT);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ telegramBotId: 'bot-1' });

    request.flush(null);
    fixture.detectChanges();
  });

  it('sends null when the mock server is selected', async () => {
    await hydrate('bot-1');
    pickBot('');
    applyButton().click();

    const request = httpMock.expectOne(TARGET_ENDPOINT);
    expect(request.request.body).toEqual({ telegramBotId: null });

    request.flush(null);
    fixture.detectChanges();
  });

  it('shows the assigned bot in the select and disables the button after a success', async () => {
    await hydrate(null);
    pickBot('bot-1');
    applyButton().click();

    httpMock.expectOne(TARGET_ENDPOINT).flush(null);
    fixture.detectChanges();

    expect(botSelect().value).toBe('bot-1');
    expect(applyButton().disabled).toBe(true);
  });

  it('confirms with «Сохранено» and never claims the bot was left unchanged', async () => {
    await hydrate(null);
    pickBot('bot-2');
    applyButton().click();

    httpMock.expectOne(TARGET_ENDPOINT).flush(null);
    fixture.detectChanges();

    expect(rowText()).toContain('Сохранено');
    expect(rowText()).not.toContain('не изменён');
  });

  it('clears a previous «Сохранено» as soon as the row is edited again', async () => {
    await hydrate(null);
    pickBot('bot-1');
    applyButton().click();
    httpMock.expectOne(TARGET_ENDPOINT).flush(null);
    fixture.detectChanges();
    expect(rowText()).toContain('Сохранено');

    pickBot('bot-2');

    expect(rowText()).not.toContain('Сохранено');
    expect(applyButton().disabled).toBe(false);
  });

  it('keeps the selection and reports the failure when the request fails', async () => {
    await hydrate(null);
    pickBot('bot-1');
    applyButton().click();

    httpMock
      .expectOne(TARGET_ENDPOINT)
      .flush(
        { statusCode: 404, message: 'Telegram bot not found' },
        { status: 404, statusText: 'Not Found' },
      );
    fixture.detectChanges();

    expect(botSelect().value).toBe('bot-1');
    expect(applyButton().disabled).toBe(false);
    expect(rowText()).toContain('Ресурс не найден');
    // The persisted value was not touched by the failed request.
    expect(
      fixture.componentInstance.service.users()[0].telegramBotId,
    ).toBeNull();
  });

  it('distinguishes an unreachable backend from a rejected key', async () => {
    await hydrate(null);
    pickBot('bot-1');
    applyButton().click();

    httpMock.expectOne(TARGET_ENDPOINT).error(new ErrorEvent('network error'), {
      status: 0,
      statusText: 'Unknown Error',
    });
    fixture.detectChanges();

    expect(rowText()).toContain('Сервер недоступен');
  });

  it('explains why the button is disabled after the admin reverts the choice', async () => {
    await hydrate('bot-1');

    pickBot('bot-2');
    pickBot('bot-1');

    expect(applyButton().disabled).toBe(true);
    expect(rowText()).toContain('Телеграм бот не изменён');
  });

  it('renders pluginType and the login-active checkbox state in the bots table', async () => {
    fixture.detectChanges();
    httpMock.expectOne(BOTS_ENDPOINT).flush([
      makeBot('bot-1', 'Support bot', {
        pluginType: 'AUTH',
        isLoginActive: true,
      }),
      makeBot('bot-2', 'Ops bot'),
    ]);
    httpMock.expectOne(USERS_ENDPOINT).flush({ items: [] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    const grid = compiled().querySelector('.bots-grid') as HTMLElement;
    const headers = Array.from(grid.querySelectorAll('th')).map((th) =>
      th.textContent?.trim(),
    );
    expect(headers).toContain('Тип плагина');
    expect(headers).toContain('Активный бот для входа');
    expect(grid.textContent).toContain('AUTH');
    expect(grid.textContent).toContain('CHAT');

    const toggles = Array.from(
      grid.querySelectorAll<HTMLInputElement>('.login-active-toggle'),
    );
    expect(toggles.map((toggle) => toggle.checked)).toEqual([true, false]);
  });

  it('sends PATCH isLoginActive and reloads the list with the backend auto-reset', async () => {
    fixture.detectChanges();
    httpMock.expectOne(BOTS_ENDPOINT).flush([
      makeBot('bot-1', 'Support bot', {
        pluginType: 'AUTH',
        isLoginActive: true,
      }),
      makeBot('bot-2', 'Ops bot', { pluginType: 'AUTH' }),
    ]);
    httpMock.expectOne(USERS_ENDPOINT).flush({ items: [] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    const toggles = Array.from(
      compiled().querySelectorAll<HTMLInputElement>('.login-active-toggle'),
    );
    toggles[1].click();
    fixture.detectChanges();

    const patch = httpMock.expectOne(`${BOTS_ENDPOINT}/bot-2`);
    expect(patch.request.method).toBe('PATCH');
    expect(patch.request.body).toEqual({ isLoginActive: true });
    patch.flush(
      makeBot('bot-2', 'Ops bot', {
        pluginType: 'AUTH',
        isLoginActive: true,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));

    httpMock.expectOne(BOTS_ENDPOINT).flush([
      makeBot('bot-1', 'Support bot', {
        pluginType: 'AUTH',
        isLoginActive: false,
      }),
      makeBot('bot-2', 'Ops bot', {
        pluginType: 'AUTH',
        isLoginActive: true,
      }),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    const updated = Array.from(
      compiled().querySelectorAll<HTMLInputElement>('.login-active-toggle'),
    );
    expect(updated.map((toggle) => toggle.checked)).toEqual([false, true]);
  });

  it('shows a clear error and reverts the checkbox when enabling an ineligible bot fails', async () => {
    await hydrate(null);
    const toggle = compiled().querySelector<HTMLInputElement>(
      '.login-active-toggle',
    ) as HTMLInputElement;
    toggle.click();
    fixture.detectChanges();

    httpMock.expectOne(`${BOTS_ENDPOINT}/bot-1`).flush(
      {
        statusCode: 400,
        message:
          'Bot can be login active only when pluginType is AUTH, isActive is true and botUsername is set',
        error: 'Bad Request',
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    expect(toggle.checked).toBe(false);
    expect(compiled().querySelector('.form-error')?.textContent).toContain(
      'только включённый бот типа AUTH',
    );
  });

  it('offers helper labels for all plugin types including MIXED', async () => {
    await hydrate(null);
    const select = compiled().querySelector(
      'select[data-key="pluginType"]',
    ) as HTMLSelectElement;
    const options = Array.from(select.options).map((option) => ({
      value: option.value,
      label: option.textContent?.trim(),
    }));
    expect(options).toEqual([
      { value: 'CHAT', label: 'CHAT — чат-бот' },
      { value: 'AUTH', label: 'AUTH — авторизация (вход через Telegram)' },
      { value: 'MIXED', label: 'MIXED — чат и авторизация' },
    ]);
  });

  it('sends pluginType and isLoginActive when creating a bot', async () => {
    await hydrate(null);
    const form = compiled().querySelector('.bots-form') as HTMLElement;
    const setInput = (key: string, value: string): void => {
      const input = form.querySelector(
        `[data-key="${key}"]`,
      ) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    setInput('name', 'Auth bot');
    setInput('botToken', '123:abc');
    setInput('botUsername', 'auth_bot');
    const select = form.querySelector(
      'select[data-key="pluginType"]',
    ) as HTMLSelectElement;
    select.value = 'AUTH';
    select.dispatchEvent(new Event('change'));
    const checkbox = form.querySelector(
      'input[data-key="isLoginActive"]',
    ) as HTMLInputElement;
    checkbox.click();
    fixture.detectChanges();

    (form.querySelector('form.entity-form') as HTMLFormElement).requestSubmit();
    fixture.detectChanges();

    const post = httpMock.expectOne(BOTS_ENDPOINT);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({
      name: 'Auth bot',
      botToken: '123:abc',
      botUsername: 'auth_bot',
      pluginType: 'AUTH',
      isLoginActive: true,
      settings: null,
    });
    post.flush(
      makeBot('bot-3', 'Auth bot', {
        pluginType: 'AUTH',
        isLoginActive: true,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    httpMock.expectOne(BOTS_ENDPOINT).flush([]);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  it('prefills pluginType and isLoginActive on edit and sends them on save', async () => {
    fixture.detectChanges();
    httpMock.expectOne(BOTS_ENDPOINT).flush([
      makeBot('bot-1', 'Auth bot', {
        pluginType: 'AUTH',
        isLoginActive: true,
      }),
    ]);
    httpMock.expectOne(USERS_ENDPOINT).flush({ items: [] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    const editButton = Array.from(
      compiled().querySelectorAll('.bots-grid button'),
    ).find((button) =>
      (button.textContent ?? '').includes('Редактировать'),
    ) as HTMLButtonElement;
    editButton.click();
    fixture.detectChanges();

    const form = compiled().querySelector('.bots-form') as HTMLElement;
    const select = form.querySelector(
      'select[data-key="pluginType"]',
    ) as HTMLSelectElement;
    const checkbox = form.querySelector(
      'input[data-key="isLoginActive"]',
    ) as HTMLInputElement;
    expect(select.value).toBe('AUTH');
    expect(checkbox.checked).toBe(true);

    const nameInput = form.querySelector(
      '[data-key="name"]',
    ) as HTMLInputElement;
    nameInput.value = 'Renamed auth bot';
    nameInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (form.querySelector('form.entity-form') as HTMLFormElement).requestSubmit();
    fixture.detectChanges();

    const patch = httpMock.expectOne(`${BOTS_ENDPOINT}/bot-1`);
    expect(patch.request.method).toBe('PATCH');
    expect(patch.request.body).toEqual({
      name: 'Renamed auth bot',
      isActive: true,
      botUsername: 'bot-1_bot',
      pluginType: 'AUTH',
      isLoginActive: true,
      settings: null,
    });
    patch.flush(
      makeBot('bot-1', 'Renamed auth bot', {
        pluginType: 'AUTH',
        isLoginActive: true,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    httpMock.expectOne(BOTS_ENDPOINT).flush([
      makeBot('bot-1', 'Renamed auth bot', {
        pluginType: 'AUTH',
        isLoginActive: true,
      }),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
