import { Component, inject } from '@angular/core';
import { SessionService } from '../../session.service';

@Component({
  selector: 'app-profile',
  standalone: true,
  template: `
    <div class="profile-container">
      <div class="profile-card">
        <h1>Профиль</h1>

        @if (session.profile(); as profile) {
          <section class="section">
            <h2>Аккаунт</h2>
            <div class="row">
              <span class="label">E-mail</span>
              <span class="value profile-email">{{ profile.user.email }}</span>
            </div>
            <div class="row">
              <span class="label">Роль</span>
              <span class="value profile-role">{{ profile.user.role }}</span>
            </div>
          </section>

          <section class="section">
            <h2>Telegram</h2>
            <div class="row">
              <span class="label">Бот</span>
              <span class="value telegram-bot-name">
                @if (session.isTelegramTarget()) {
                  {{ profile.user.telegramBotName || 'Назначенный бот' }}
                } @else {
                  Мок-сервер (бот не назначен)
                }
              </span>
            </div>

            <p class="hint">
              Нажмите «Привязать Telegram» — откроется чат с назначенным ботом.
              Отправьте ему команду /start, чтобы привязать этот аккаунт к
              Telegram-чату.
            </p>

            <button
              class="btn-bind-telegram"
              type="button"
              [disabled]="!session.isTelegramTarget()"
              (click)="onBindTelegram()"
            >
              Привязать Telegram
            </button>

            @if (!session.isTelegramTarget()) {
              <p class="hint telegram-disabled-hint" role="status">
                Администратор ещё не назначил вам Telegram-бота, поэтому
                привязка пока недоступна.
              </p>
            }
          </section>
        }
      </div>
    </div>
  `,
  styles: [
    `
      .profile-container {
        display: flex;
        justify-content: center;
        padding: 2rem;
        min-height: 100%;
        background: #0f172a;
      }

      .profile-card {
        background: #1e293b;
        color: #e2e8f0;
        border: 1px solid #334155;
        border-radius: 12px;
        padding: 2rem;
        max-width: 560px;
        width: 100%;
      }

      h1 {
        margin: 0 0 1.5rem 0;
        color: #38bdf8;
        font-size: 1.5rem;
      }

      h2 {
        margin: 0 0 0.75rem 0;
        color: #94a3b8;
        font-size: 0.875rem;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }

      .section {
        padding-bottom: 1.25rem;
        margin-bottom: 1.25rem;
        border-bottom: 1px solid #334155;
      }

      .section:last-child {
        padding-bottom: 0;
        margin-bottom: 0;
        border-bottom: none;
      }

      .row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 0.4rem 0;
      }

      .label {
        color: #94a3b8;
        font-size: 0.875rem;
      }

      .value {
        font-weight: 500;
        font-size: 0.95rem;
      }

      .hint {
        margin: 1rem 0 0 0;
        color: #94a3b8;
        font-size: 0.85rem;
        line-height: 1.4;
      }

      .btn-bind-telegram {
        margin-top: 0.75rem;
        padding: 0.65rem 1.1rem;
        font-size: 0.95rem;
        font-weight: 600;
        color: #fff;
        background: #2aabee;
        border: none;
        border-radius: 6px;
        cursor: pointer;
        transition: background 0.2s;
      }

      .btn-bind-telegram:hover:not(:disabled) {
        background: #229ed9;
      }

      .btn-bind-telegram:disabled {
        background: #475569;
        cursor: not-allowed;
        opacity: 0.7;
      }
    `,
  ],
})
export class ProfileComponent {
  readonly session = inject(SessionService);

  onBindTelegram(): void {
    this.session.launchTelegram();
  }
}
