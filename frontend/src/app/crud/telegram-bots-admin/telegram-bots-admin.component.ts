import {
  Component,
  OnInit,
  TemplateRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import type { CrudFormField, CrudFormFieldValue } from '../crud-form.component';
import { CrudFormComponent } from '../crud-form.component';
import type { CrudGridColumn } from '../crud-grid.component';
import { CrudGridComponent } from '../crud-grid.component';
import {
  AdminUser,
  TelegramBot,
  TelegramBotPluginType,
  TelegramBotsAdminService,
  TelegramBotsSource,
} from '../telegram-bots-admin.service';

/** Bot id value that resets a user's target back to the mock server. */
const MOCK_TARGET = '';

/** Backend limits (mirror TelegramBotsService normalize* rules). */
const MAX_NAME_LENGTH = 128;
const MAX_TOKEN_LENGTH = 256;
const MAX_USERNAME_LENGTH = 64;

/** Submit-blocker labels of the form fields, in check order. */
const BLOCKER_LABELS: Readonly<Record<string, string>> = {
  name: 'имя',
  botToken: 'токен',
  botUsername: 'username',
  pluginType: 'тип плагина',
  settings: 'settings',
};

/**
 * Admin console for Telegram bots on the generic CRUD stack (spec
 * generic-crud): the bots table and form are grid/form configuration themed
 * through the `--grid-*`/`--form-*` custom properties, plus the bespoke
 * per-user assignment of the bot that serves the user (own bot or the mock
 * server via `PUT /admin/users/:id/telegram-target`).
 */
@Component({
  selector: 'app-telegram-bots-admin',
  standalone: true,
  imports: [CrudGridComponent, CrudFormComponent],
  template: `
    <div class="page">
      <header class="page-header">
        <h1>Telegram-боты</h1>
      </header>

      <ng-template #loginActiveCell let-bot>
        <input
          type="checkbox"
          class="login-active-toggle"
          [checked]="bot.isLoginActive"
          [disabled]="loginSaving(bot)"
          (change)="onToggleLoginActive(bot, $event)"
        />
      </ng-template>

      <section class="panel">
        <h2>Свои боты</h2>

        <app-crud-grid
          class="bots-grid"
          [rows]="botsSource.items()"
          [loading]="botsSource.loading()"
          [error]="botsSource.error()"
          [actionError]="tableError()"
          [columns]="botColumns()"
          emptyMessage="Нет ботов — создайте первого."
          [confirmMessage]="confirmBotDelete"
          (edit)="onEdit($event)"
          (remove)="onDelete($event)"
          (toggled)="onToggleActive($event)"
        />

        <div class="guide">
          <h3 class="guide-title">Как создать бота и получить токен</h3>
          <ol class="guide-steps">
            <li>
              Откройте в Telegram официальный сервис
              <span class="mono">&#64;BotFather</span> (t.me/BotFather).
            </li>
            <li>
              Отправьте команду <span class="mono">/newbot</span>, затем задайте
              отображаемое имя и username — он должен оканчиваться на
              <span class="mono">bot</span> (например,
              <span class="mono">my_support_bot</span>).
            </li>
            <li>
              В ответ &#64;BotFather выдаст токен вида
              <span class="mono">123456789:AAHabcdefghijklmnopqrstuvwxyz</span>.
              Скопируйте его <b>целиком</b> и вставьте в поле «Токен».
            </li>
            <li>
              Чтобы бот читал сообщения в группах, отключите приватность
              командой <span class="mono">/setprivacy</span> →
              <span class="mono">Turn off</span> (по желанию).
            </li>
            <li>
              Токен — это секрет. Он сохраняется как есть и больше не
              отображается полностью (в списке маскируется), поэтому храните его
              в надёжном месте.
            </li>
          </ol>
        </div>

        <app-crud-form
          class="bots-form"
          #botForm
          [title]="editingId() ? 'Редактировать бота' : 'Новый бот'"
          [fields]="botFields()"
          [editing]="editingId() !== null"
          [error]="formError()"
          [submitting]="submitting()"
          createLabel="Создать"
          editLabel="Сохранить"
          savingLabel="Сохранение…"
          cancelLabel="Отмена"
          (save)="onSubmitForm($event)"
          (cancelled)="onCancelEdit()"
        >
          @if (submitReason(); as reason) {
            <p class="reason" role="status">{{ reason }}</p>
          }
        </app-crud-form>
      </section>

      <section class="panel">
        <h2>Телеграм бот для пользователей</h2>

        @if (service.users().length === 0) {
          <p class="empty">Нет пользователей.</p>
        }

        <table class="users-table">
          <thead>
            <tr>
              <th>E-mail</th>
              <th>Роль</th>
              <th>Телеграм бот</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            @for (user of service.users(); track user.id) {
              <tr>
                <td>{{ user.email }}</td>
                <td>{{ user.role }}</td>
                <td>
                  <!--
                    No ngModel here on purpose: SelectControlValueAccessor only
                    re-selects an option for values registered through ngValue,
                    so a plain [value] option can never be written back to the
                    DOM — the row would keep showing the previous bot after a
                    successful assignment. [selected] is derived from the same
                    reactive source, so the row always renders the effective
                    choice. Backticks are forbidden inside this inline template
                    comment: they would terminate the surrounding template
                    literal.
                  -->
                  <select
                    [name]="'telegram-bot-' + user.id"
                    (change)="onSelectBot(user, $event)"
                    [disabled]="botSaving(user)"
                  >
                    <option
                      [value]="mockTarget"
                      [selected]="selectedBot(user) === mockTarget"
                    >
                      Мок-сервер
                    </option>
                    @for (bot of botsSource.items(); track bot.id) {
                      <option
                        [value]="bot.id"
                        [selected]="selectedBot(user) === bot.id"
                      >
                        {{ bot.name }}
                      </option>
                    }
                  </select>
                </td>
                <td class="row-actions">
                  @if (botSaving(user)) {
                    <span class="reason-inline" role="status">Сохранение…</span>
                  }
                  @if (showsSavedHint(user)) {
                    <span class="saved-inline" role="status">Сохранено</span>
                  }
                  @if (showsUnchangedHint(user)) {
                    <span class="reason-inline">Телеграм бот не изменён</span>
                  }
                  <button
                    type="button"
                    (click)="onApplyBot(user)"
                    [disabled]="!botDirty(user) || botSaving(user)"
                  >
                    Назначить
                  </button>
                  @if (botError(user)) {
                    <span class="field-error row-error">{{
                      botError(user)
                    }}</span>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </section>
    </div>
  `,
  styles: [
    `
      .page {
        max-width: 1000px;
        margin: 0 auto;
        padding: 1rem 1.5rem 3rem;
        color: #e2e8f0;
        font-family:
          'Inter',
          -apple-system,
          BlinkMacSystemFont,
          'Segoe UI',
          Roboto,
          sans-serif;
      }
      .page-header h1 {
        font-size: 1.5rem;
        margin: 0 0 1rem;
      }
      .panel {
        background: #1e293b;
        border: 1px solid #334155;
        border-radius: 8px;
        padding: 1rem 1.25rem;
        margin-bottom: 1.5rem;
      }
      .panel h2 {
        font-size: 1.1rem;
        margin: 0 0 0.75rem;
        color: #38bdf8;
      }
      .bots-grid {
        --grid-border: #334155;
        --grid-header-color: #94a3b8;
        --grid-link: #38bdf8;
        --grid-danger: #f87171;
        --grid-muted: #94a3b8;
      }
      .bots-form {
        --form-border: #334155;
        --form-max-width: 480px;
        --form-label-color: #cbd5e1;
        --form-control-border: #334155;
        --form-control-bg: #0f172a;
        --form-control-color: #e2e8f0;
        --form-danger: #f87171;
        --form-hint-color: #94a3b8;
        --form-link: #94a3b8;
        --form-button-bg: #38bdf8;
        --form-button-color: #0f172a;
      }
      .empty {
        color: #94a3b8;
        font-style: italic;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 1rem;
      }
      th,
      td {
        text-align: left;
        padding: 0.4rem 0.5rem;
        border-bottom: 1px solid #334155;
        font-size: 0.9rem;
      }
      th {
        color: #94a3b8;
        font-weight: 600;
      }
      .mono {
        font-family: monospace;
        font-size: 0.85rem;
      }
      .row-actions {
        white-space: nowrap;
        text-align: right;
      }
      .guide {
        background: #0f172a;
        border: 1px solid #334155;
        border-radius: 8px;
        padding: 0.75rem 1rem;
        margin-bottom: 1.25rem;
      }
      .guide-title {
        margin: 0 0 0.5rem;
        font-size: 0.95rem;
        color: #38bdf8;
      }
      .guide-steps {
        margin: 0;
        padding-left: 1.25rem;
        font-size: 0.85rem;
        color: #cbd5e1;
        line-height: 1.5;
      }
      .guide-steps li {
        margin-bottom: 0.3rem;
      }
      select {
        padding: 0.3rem 0.4rem;
        background: #0f172a;
        color: #e2e8f0;
        border: 1px solid #334155;
        border-radius: 6px;
      }
      .field-error {
        display: block;
        color: #f87171;
        font-size: 0.78rem;
        margin-top: 0.2rem;
      }
      .reason {
        color: #fbbf24;
        font-size: 0.8rem;
        margin: 0.25rem 0 0;
      }
      .reason-inline {
        color: #94a3b8;
        font-size: 0.75rem;
        margin-right: 0.5rem;
      }
      .saved-inline {
        color: #4ade80;
        font-size: 0.75rem;
        margin-right: 0.5rem;
      }
      .row-error {
        margin-top: 0.25rem;
        text-align: left;
      }
      .users-table .row-actions button {
        padding: 0.3rem 0.8rem;
        font-size: 0.85rem;
        font-weight: 600;
        color: #0f172a;
        background: #38bdf8;
        border: none;
        border-radius: 6px;
        cursor: pointer;
      }
      .users-table .row-actions button:disabled {
        background: #475569;
        color: #94a3b8;
        cursor: default;
      }
    `,
  ],
})
export class TelegramBotsAdminComponent implements OnInit {
  readonly botsSource = inject(TelegramBotsSource);
  readonly service = inject(TelegramBotsAdminService);

  private readonly botForm = viewChild<CrudFormComponent>('botForm');

  private readonly loginActiveCell =
    viewChild<TemplateRef<{ $implicit: TelegramBot }>>('loginActiveCell');

  /** Bot being edited, or null when the form creates a new bot. */
  readonly editingId = signal<string | null>(null);
  readonly submitting = signal(false);
  readonly formError = signal<string | null>(null);
  /** Failure of the last row action on the bots table (toggle/delete). */
  readonly tableError = signal<string | null>(null);

  /**
   * Per-user pending bot choice keyed by user id ('' = mock server). A signal
   * so the row's select, the «Назначить» button and the hints re-render on
   * every change instead of relying on the incidental change-detection tick.
   */
  readonly pendingTargets = signal<Record<string, string>>({});

  /** Rows whose assignment succeeded — shows «Сохранено» instead of a hint. */
  readonly savedTargets = signal<Record<string, boolean>>({});

  /** Bots whose login-active flag toggle request is in flight. */
  readonly loginSavingIds = signal<Record<string, boolean>>({});

  readonly mockTarget = MOCK_TARGET;

  // ---- bots grid --------------------------------------------------------

  readonly botColumns = computed<CrudGridColumn<TelegramBot>[]>(() => [
    { header: 'Имя', value: (bot) => bot.name },
    { header: 'Токен', value: (bot) => bot.botToken, mono: true },
    { header: 'Username', value: (bot) => bot.botUsername ?? '—' },
    { header: 'Тип плагина', value: (bot) => bot.pluginType },
    { header: 'Активен', toggle: true, checked: (bot) => bot.isActive },
    {
      header: 'Активный бот для входа',
      cell: this.loginActiveCell(),
    },
  ]);

  readonly confirmBotDelete = (bot: TelegramBot): string =>
    `Удалить бота «${bot.name}»?`;

  // ---- bot form ---------------------------------------------------------

  /**
   * Field configuration (spec generic-crud): backend limits become native
   * maxlength plus explicit validators that mirror TelegramBotsService
   * normalize* rules; the token is required on create only, its placeholder
   * and hint depend on whether a secret is being replaced.
   */
  readonly botFields = computed<CrudFormField[]>(() => {
    const editing = this.editingId() !== null;
    return [
      {
        key: 'name',
        label: 'Имя',
        type: 'text',
        maxLength: MAX_NAME_LENGTH,
        requiredMessage: 'Укажите имя бота (обязательное поле).',
        validate: (value) =>
          String(value).length > MAX_NAME_LENGTH
            ? `Имя длиннее ${MAX_NAME_LENGTH} символов.`
            : null,
      },
      {
        key: 'botToken',
        label: 'Токен @BotFather',
        type: 'text',
        maxLength: MAX_TOKEN_LENGTH,
        optionalOnEdit: true,
        placeholder: editing
          ? 'не изменять — оставить пустым'
          : '123456789:AAH...',
        hint: editing
          ? 'Токен маскируется при чтении; оставьте поле пустым, чтобы не менять секрет.'
          : undefined,
        requiredMessage:
          'Скопируйте и вставьте токен, который выдал @BotFather.',
        validate: (value) => {
          const text = String(value);
          if (text.length > MAX_TOKEN_LENGTH) {
            return `Токен длиннее ${MAX_TOKEN_LENGTH} символов.`;
          }
          // Light sanity check that never rejects a genuine BotFather token:
          // it must be "<digits>:<secret>" without surrounding whitespace.
          if (/\s/.test(text) || !/^\d+:.+$/.test(text)) {
            return 'Похоже, токен неполный. Формат из @BotFather: цифры, двоеточие, затем секрет (без пробелов).';
          }
          return null;
        },
      },
      {
        key: 'botUsername',
        label: 'Username (для deep-link)',
        type: 'text',
        maxLength: MAX_USERNAME_LENGTH,
        validate: (value) =>
          String(value).length > MAX_USERNAME_LENGTH
            ? `Username длиннее ${MAX_USERNAME_LENGTH} символов.`
            : null,
      },
      {
        key: 'pluginType',
        label: 'Тип плагина',
        type: 'select',
        initial: 'CHAT',
        options: [
          { value: 'CHAT', label: 'CHAT — чат-бот' },
          { value: 'AUTH', label: 'AUTH — авторизация (вход через Telegram)' },
          { value: 'MIXED', label: 'MIXED — чат и авторизация' },
        ],
        requiredMessage: 'Выберите тип плагина.',
      },
      {
        key: 'isLoginActive',
        label: 'Активный бот для входа',
        type: 'checkbox',
      },
      {
        key: 'settings',
        label: 'Settings (JSON)',
        type: 'text',
        multiline: true,
        placeholder: '{"welcome": "Hello"}',
        validate: (value) => {
          const text = String(value);
          if (!text) {
            return null;
          }
          try {
            const parsed = JSON.parse(text) as unknown;
            if (
              parsed === null ||
              typeof parsed !== 'object' ||
              Array.isArray(parsed)
            ) {
              return 'Settings должен быть JSON-объектом, например {"welcome": "Hello"}.';
            }
            return null;
          } catch {
            return 'Некорректный JSON — проверьте кавычки и скобки.';
          }
        },
      },
    ];
  });

  /**
   * Human-readable explanation of why the submit did not go through. Shown
   * only after a submit attempt (the stack keeps the button enabled), with
   * the blockers in the classic order.
   */
  readonly submitReason = computed<string | null>(() => {
    const form = this.botForm();
    if (!form || !form.submitAttempted() || form.formValid()) {
      return null;
    }
    const blockers: string[] = [];
    for (const [key, label] of Object.entries(BLOCKER_LABELS)) {
      if (this.blockerMessage(key)) {
        blockers.push(label);
      }
    }
    return `Кнопка неактивна: проверьте — ${blockers.join(', ')}.`;
  });

  ngOnInit(): void {
    void this.botsSource.load();
    this.service.fetchUsers();
  }

  // ---- bot CRUD --------------------------------------------------------

  onSubmitForm(values: Record<string, CrudFormFieldValue>): void {
    const { name, botToken, botUsername, pluginType, isLoginActive, settings } =
      values as unknown as {
        name: string;
        botToken: string;
        botUsername?: string;
        pluginType: TelegramBotPluginType;
        isLoginActive: boolean;
        settings: string;
      };
    const parsed = this.parseSettings(settings);
    if (parsed.invalid) {
      this.formError.set('Некорректный JSON — проверьте кавычки и скобки.');
      return;
    }
    const id = this.editingId();

    this.submitting.set(true);
    const operation = id
      ? this.botsSource.updateBot(id, {
          name,
          isActive: this.currentlyActive(id),
          botUsername: botUsername || null,
          pluginType,
          isLoginActive,
          settings: parsed.value,
          ...(botToken ? { botToken } : {}),
        })
      : this.botsSource.createBot({
          name,
          botToken,
          botUsername: botUsername || undefined,
          pluginType,
          isLoginActive,
          settings: parsed.value,
        });
    operation
      .then(() => this.resetForm())
      .catch((error: unknown) => {
        this.formError.set(
          error instanceof Error ? error.message : String(error),
        );
      })
      .finally(() => this.submitting.set(false));
  }

  onEdit(bot: TelegramBot): void {
    this.editingId.set(bot.id);
    this.tableError.set(null);
    this.formError.set(null);
    this.requireForm().prefill({
      name: bot.name,
      botToken: '',
      botUsername: bot.botUsername ?? '',
      pluginType: bot.pluginType,
      isLoginActive: bot.isLoginActive,
      settings: bot.settings ? JSON.stringify(bot.settings, null, 2) : '',
    });
  }

  onCancelEdit(): void {
    this.resetForm();
  }

  onDelete(bot: TelegramBot): void {
    this.tableError.set(null);
    if (this.editingId() === bot.id) {
      this.resetForm();
    }
    this.botsSource.deleteBot(bot.id).catch((error: unknown) => {
      this.tableError.set(
        error instanceof Error ? error.message : String(error),
      );
    });
  }

  onToggleActive({
    row,
    checked,
  }: {
    row: TelegramBot;
    checked: boolean;
  }): void {
    this.tableError.set(null);
    this.botsSource
      .updateBot(row.id, { isActive: checked })
      .catch((error: unknown) => {
        this.tableError.set(
          error instanceof Error ? error.message : String(error),
        );
      });
  }

  /** Whether the login-active flag of the bot is being saved. */
  loginSaving(bot: TelegramBot): boolean {
    return !!this.loginSavingIds()[bot.id];
  }

  /**
   * Toggles «Активный бот для входа» from the table. On success the source
   * reloads the list, so the backend's auto-reset of the previous login bot
   * becomes visible; on failure the checkbox is reverted and the mapped
   * error (including the eligibility rejection) is shown under the table.
   */
  onToggleLoginActive(row: TelegramBot, event: Event): void {
    const input = event.target as HTMLInputElement;
    const checked = input.checked;
    this.tableError.set(null);
    this.loginSavingIds.update((s) => ({ ...s, [row.id]: true }));
    this.botsSource
      .updateBot(row.id, { isLoginActive: checked })
      .catch((error: unknown) => {
        input.checked = row.isLoginActive;
        this.tableError.set(
          error instanceof Error ? error.message : String(error),
        );
      })
      .finally(() => {
        this.loginSavingIds.update((s) => {
          const rest = { ...s };
          delete rest[row.id];
          return rest;
        });
      });
  }

  // ---- bot assignment ---------------------------------------------------

  /** Current effective bot choice for the user row (pending or persisted). */
  selectedBot(user: AdminUser): string {
    return this.pendingTargets()[user.id] ?? user.telegramBotId ?? MOCK_TARGET;
  }

  onSelectBot(user: AdminUser, event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.pendingTargets.update((p) => ({ ...p, [user.id]: value }));
    // A new edit supersedes the previous "saved" confirmation.
    this.savedTargets.update((s) => ({ ...s, [user.id]: false }));
  }

  /** Whether the row's selection differs from the persisted bot. */
  botDirty(user: AdminUser): boolean {
    return this.selectedBot(user) !== (user.telegramBotId ?? MOCK_TARGET);
  }

  /** Whether an assignment request for this row is in flight. */
  botSaving(user: AdminUser): boolean {
    return !!this.service.savingTargets()[user.id];
  }

  /** Failure reason of the last assignment attempt for this row. */
  botError(user: AdminUser): string | null {
    return this.service.targetErrors()[user.id] ?? null;
  }

  /** True once the admin has touched this row's select. */
  botTouched(user: AdminUser): boolean {
    return this.pendingTargets()[user.id] !== undefined;
  }

  /**
   * The "nothing to apply" explanation is only meaningful after the admin has
   * actually interacted with the row (e.g. picked a bot and switched it back),
   * never on a freshly loaded table.
   */
  showsUnchangedHint(user: AdminUser): boolean {
    return (
      this.botTouched(user) && !this.botDirty(user) && !this.botSaving(user)
    );
  }

  showsSavedHint(user: AdminUser): boolean {
    return (
      !!this.savedTargets()[user.id] &&
      !this.botTouched(user) &&
      !this.botSaving(user)
    );
  }

  onApplyBot(user: AdminUser): void {
    const selected = this.selectedBot(user);
    this.service
      .setTarget(user.id, selected === MOCK_TARGET ? null : selected)
      .subscribe({
        // Only a successful response drops the pending choice; the persisted
        // value now comes from the patched `users` signal.
        next: () => {
          this.pendingTargets.update((p) => {
            const rest = { ...p };
            delete rest[user.id];
            return rest;
          });
          this.savedTargets.update((s) => ({ ...s, [user.id]: true }));
        },
        // On failure the selection stays put so the row still shows what the
        // admin wanted, the button remains enabled for a retry, and the
        // mapped reason explains why nothing was applied.
        error: () => undefined,
      });
  }

  // ---- helpers ----------------------------------------------------------

  private requireForm(): CrudFormComponent {
    const form = this.botForm();
    if (!form) {
      throw new Error('Bot form is not rendered yet');
    }
    return form;
  }

  private resetForm(): void {
    this.editingId.set(null);
    this.formError.set(null);
    this.requireForm().resetForm();
  }

  /** Validation message of a form field by its key, or null. */
  private blockerMessage(key: string): string | null {
    const form = this.botForm();
    if (!form) {
      return null;
    }
    const field = this.botFields().find((item) => item.key === key);
    return field ? form.errorFor(field) : null;
  }

  private currentlyActive(botId: string): boolean {
    return (
      this.botsSource.items().find((bot) => bot.id === botId)?.isActive ?? true
    );
  }

  private parseSettings(raw: string): {
    invalid: boolean;
    value: Record<string, unknown> | null;
  } {
    if (!raw) {
      return { invalid: false, value: null };
    }
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (
        parsed === null ||
        typeof parsed !== 'object' ||
        Array.isArray(parsed)
      ) {
        return { invalid: true, value: null };
      }
      return { invalid: false, value: parsed as Record<string, unknown> };
    } catch {
      return { invalid: true, value: null };
    }
  }
}
