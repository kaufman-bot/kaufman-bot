import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { SessionService } from '../../session.service';
import { TelegramLoginService } from './telegram-login.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="login-container">
      <div class="login-card">
        <h1>Вход в Kaufman Bot</h1>
        <p class="subtitle">Введите API-ключ для доступа к чату</p>

        <form (ngSubmit)="onSubmit()" #loginForm="ngForm">
          <div class="form-group">
            <label for="apiKey">API Key</label>
            <input
              type="text"
              id="apiKey"
              name="apiKey"
              [(ngModel)]="apiKey"
              required
              autocomplete="current-password"
              [disabled]="loading()"
              placeholder="sk-..."
            />
          </div>

          @if (restoredKey() && apiKey.trim() && !error()) {
            <p class="restored-hint">
              Ключ взят из сохранённой сессии — нажмите «Войти», вводить его
              заново не нужно.
            </p>
          }

          @if (error()) {
            <div class="error-message">
              {{ error() }}
            </div>
          }

          <button type="submit" [disabled]="loading() || !apiKey.trim()">
            @if (loading()) {
              Вход...
            } @else {
              Войти
            }
          </button>
        </form>

        @if (!session.isAuthenticated() && telegramLogin.enabled()) {
          <div class="telegram-login">
            <div class="separator"><span>или</span></div>
            <button
              type="button"
              class="btn-telegram"
              [disabled]="loading() || telegramLogin.isWaiting()"
              (click)="onTelegramLogin()"
            >
              Войти с помощью Telegram
            </button>
            @if (telegramLogin.isWaiting()) {
              <p class="telegram-status" role="status">
                {{ telegramWaitingMessage() }}
              </p>
            }
            @if (telegramLogin.status() === 'error' && telegramLogin.error()) {
              <div class="error-message telegram-error" role="alert">
                {{ telegramLogin.error() }}
              </div>
            }
          </div>
        }
      </div>
    </div>
  `,
  styles: [
    `
      .login-container {
        display: flex;
        justify-content: center;
        align-items: center;
        min-height: 100vh;
        background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      }

      .login-card {
        background: white;
        padding: 2rem;
        border-radius: 8px;
        box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
        max-width: 400px;
        width: 100%;
      }

      h1 {
        margin: 0 0 0.5rem 0;
        color: #333;
        font-size: 1.5rem;
      }

      .subtitle {
        margin: 0 0 1.5rem 0;
        color: #666;
        font-size: 0.9rem;
      }

      .form-group {
        margin-bottom: 1rem;
      }

      label {
        display: block;
        margin-bottom: 0.5rem;
        color: #333;
        font-weight: 500;
      }

      input {
        width: 100%;
        padding: 0.75rem;
        border: 1px solid #ddd;
        border-radius: 4px;
        font-size: 1rem;
        box-sizing: border-box;
      }

      input:focus {
        outline: none;
        border-color: #667eea;
      }

      input:disabled {
        background: #f5f5f5;
        cursor: not-allowed;
      }

      .restored-hint {
        margin: -0.5rem 0 1rem 0;
        color: #4a5568;
        font-size: 0.85rem;
      }

      .error-message {
        background: #fee;
        color: #c33;
        padding: 0.75rem;
        border-radius: 4px;
        margin-bottom: 1rem;
        font-size: 0.9rem;
      }

      button {
        width: 100%;
        padding: 0.75rem;
        background: #667eea;
        color: white;
        border: none;
        border-radius: 4px;
        font-size: 1rem;
        cursor: pointer;
        transition: background 0.2s;
      }

      button:hover:not(:disabled) {
        background: #5568d3;
      }

      button:disabled {
        background: #ccc;
        cursor: not-allowed;
      }

      .telegram-login {
        margin-top: 0.5rem;
      }

      .separator {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        margin: 1rem 0;
        color: #888;
        font-size: 0.85rem;
      }

      .separator::before,
      .separator::after {
        content: '';
        flex: 1;
        height: 1px;
        background: #e2e8f0;
      }

      .btn-telegram {
        background: #2aabee;
      }

      .btn-telegram:hover:not(:disabled) {
        background: #229ed9;
      }

      .telegram-status {
        margin: 0.75rem 0 0 0;
        color: #4a5568;
        font-size: 0.85rem;
      }

      .telegram-error {
        margin-top: 0.75rem;
        margin-bottom: 0;
      }
    `,
  ],
})
export class LoginComponent implements OnInit {
  readonly session = inject(SessionService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  readonly telegramLogin = inject(TelegramLoginService);

  apiKey = this.session.storedApiKey() ?? '';
  loading = signal(false);
  error = signal<string | null>(null);

  readonly telegramWaitingMessage = computed(() => {
    const botName = this.telegramLogin.botName();
    return botName
      ? `Откройте Telegram и подтвердите вход в боте «${botName}». Ожидаем подтверждение…`
      : 'Откройте Telegram и подтвердите вход в боте. Ожидаем подтверждение…';
  });

  ngOnInit(): void {
    this.telegramLogin.loadConfig();
  }

  onTelegramLogin(): void {
    this.telegramLogin.startLogin();
  }

  /**
   * True when the field was prefilled from the key saved in the browser: the
   * session was lost on the way (a reload while the backend was unreachable)
   * but the key itself is still there, so the user only has to confirm it.
   */
  readonly restoredKey = signal(!!this.apiKey);

  onSubmit(): void {
    if (!this.apiKey.trim() || this.loading()) {
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    this.session.login(this.apiKey).subscribe({
      next: (profile) => {
        this.loading.set(false);
        if (profile) {
          // Login successful; redirect to returnUrl or appropriate home
          const returnUrl =
            this.route.snapshot.queryParams['returnUrl'] ||
            (profile.user.role === 'ADMIN' ? '/mock-bot' : '/chat');
          this.router.navigateByUrl(returnUrl);
        } else {
          this.error.set('Неверный API-ключ');
        }
      },
      error: () => {
        this.loading.set(false);
        this.error.set('Ошибка входа. Попробуйте позже.');
      },
    });
  }
}
