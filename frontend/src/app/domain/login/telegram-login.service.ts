import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  DestroyRef,
  Injectable,
  PLATFORM_ID,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { Subscription, catchError, of } from 'rxjs';
import { SessionService } from '../../session.service';

const API_V1 = '/api/v1';

/** How often the browser polls the status of a pending login session. */
export const TELEGRAM_LOGIN_POLL_INTERVAL_MS = 2000;

const SESSION_CREATE_ERROR =
  'Не удалось начать вход через Telegram. Попробуйте ещё раз.';
const SESSION_EXPIRED_ERROR =
  'Время ожидания входа через Telegram истекло. Нажмите кнопку ещё раз.';
const SESSION_CONSUMED_ERROR =
  'Сессия входа через Telegram уже использована. Нажмите кнопку ещё раз.';
const SESSION_POLL_ERROR = 'Ошибка входа через Telegram. Попробуйте ещё раз.';
const LOGIN_FAILED_ERROR =
  'Не удалось войти через Telegram. Попробуйте ещё раз.';

export interface TelegramLoginConfig {
  enabled: boolean;
  botName: string | null;
  botUsername: string | null;
}

export interface TelegramLoginSessionCreated {
  hash: string;
  url: string;
  botUsername: string;
  expiresAt: string;
}

export type TelegramLoginSessionStatus =
  'PENDING' | 'CONFIRMED' | 'CONSUMED' | 'EXPIRED';

export interface TelegramLoginSessionStatusResponse {
  status: TelegramLoginSessionStatus;
  apiKey?: string | null;
}

export type TelegramLoginAttemptStatus = 'idle' | 'waiting' | 'error';

/**
 * Drives the "Войти с помощью Telegram" flow: loads whether the public login
 * is available, creates a browser login session, opens the bot deep-link and
 * polls the session until it is confirmed, expired, consumed or fails. On
 * CONFIRMED the issued API key goes through the regular `SessionService.login`
 * so the browser ends up with a normal session.
 */
@Injectable({ providedIn: 'root' })
export class TelegramLoginService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);

  private readonly configSignal = signal<TelegramLoginConfig>({
    enabled: false,
    botName: null,
    botUsername: null,
  });
  private readonly statusSignal = signal<TelegramLoginAttemptStatus>('idle');
  private readonly errorSignal = signal<string | null>(null);

  /** Whether a login-active AUTH or MIXED bot is configured on the backend. */
  readonly enabled = computed(() => this.configSignal().enabled);

  /** Display name of the active login bot, when enabled. */
  readonly botName = computed(() => this.configSignal().botName);

  /** Telegram username of the active login bot, when enabled. */
  readonly botUsername = computed(() => this.configSignal().botUsername);

  /** State of the current login attempt. */
  readonly status = this.statusSignal.asReadonly();

  /** Human-readable failure/expiry message of the last attempt. */
  readonly error = this.errorSignal.asReadonly();

  /** True while a session is waiting for confirmation in Telegram. */
  readonly isWaiting = computed(() => this.statusSignal() === 'waiting');

  private configLoaded = false;
  private attempt?: Subscription;
  private pollTimer?: ReturnType<typeof setTimeout>;
  private expiryTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    this.destroyRef.onDestroy(() => this.stopAttempt());
  }

  /**
   * Loads `GET /api/v1/auth/telegram` once. Any transport/server error leaves
   * Telegram login disabled so the button simply stays hidden.
   */
  loadConfig(): void {
    if (this.configLoaded || !isPlatformBrowser(this.platformId)) {
      return;
    }
    this.configLoaded = true;

    this.http
      .get<TelegramLoginConfig>(`${API_V1}/auth/telegram`)
      .pipe(catchError(() => of(null)))
      .subscribe((config) => {
        if (config?.enabled) {
          this.configSignal.set({
            enabled: true,
            botName: config.botName ?? null,
            botUsername: config.botUsername ?? null,
          });
        } else {
          this.configSignal.set({
            enabled: false,
            botName: null,
            botUsername: null,
          });
        }
      });
  }

  /**
   * Creates a login session, opens its Telegram deep-link in a new tab and
   * polls the status until the flow reaches a terminal state. A second call
   * while an attempt is waiting is ignored.
   */
  startLogin(): void {
    if (!isPlatformBrowser(this.platformId) || this.isWaiting()) {
      return;
    }

    this.stopAttempt();
    this.errorSignal.set(null);
    this.statusSignal.set('waiting');

    const attempt = new Subscription();
    this.attempt = attempt;

    attempt.add(
      this.http
        .post<TelegramLoginSessionCreated>(
          `${API_V1}/auth/telegram/sessions`,
          {},
        )
        .subscribe({
          next: (created) => this.onSessionCreated(created, attempt),
          error: () => this.failAttempt(SESSION_CREATE_ERROR),
        }),
    );
  }

  /** Stops polling/timers and returns the attempt state to idle. */
  cancel(): void {
    this.stopAttempt();
    this.statusSignal.set('idle');
    this.errorSignal.set(null);
  }

  private onSessionCreated(
    created: TelegramLoginSessionCreated,
    attempt: Subscription,
  ): void {
    if (attempt.closed) {
      return;
    }

    this.openDeepLink(created.url);

    const expiresAtMs = Date.parse(created.expiresAt);
    const remainingMs = expiresAtMs - Date.now();
    if (!Number.isFinite(expiresAtMs) || remainingMs <= 0) {
      this.failAttempt(SESSION_EXPIRED_ERROR);
      return;
    }

    this.expiryTimer = setTimeout(() => {
      this.expiryTimer = undefined;
      this.failAttempt(SESSION_EXPIRED_ERROR);
    }, remainingMs);

    this.pollSession(created.hash, attempt);
  }

  private pollSession(hash: string, attempt: Subscription): void {
    if (attempt.closed) {
      return;
    }

    attempt.add(
      this.http
        .get<TelegramLoginSessionStatusResponse>(
          `${API_V1}/auth/telegram/sessions/${encodeURIComponent(hash)}`,
        )
        .subscribe({
          next: (response) => {
            if (attempt.closed) {
              return;
            }
            if (this.handleSessionStatus(response)) {
              return;
            }
            this.pollTimer = setTimeout(() => {
              this.pollTimer = undefined;
              this.pollSession(hash, attempt);
            }, TELEGRAM_LOGIN_POLL_INTERVAL_MS);
          },
          error: () => this.failAttempt(SESSION_POLL_ERROR),
        }),
    );
  }

  /** Returns true when the status ended the attempt. */
  private handleSessionStatus(
    response: TelegramLoginSessionStatusResponse,
  ): boolean {
    switch (response.status) {
      case 'CONFIRMED':
        if (response.apiKey) {
          this.completeLogin(response.apiKey);
        } else {
          this.failAttempt(SESSION_POLL_ERROR);
        }
        return true;
      case 'EXPIRED':
        this.failAttempt(SESSION_EXPIRED_ERROR);
        return true;
      case 'CONSUMED':
        this.failAttempt(SESSION_CONSUMED_ERROR);
        return true;
      case 'PENDING':
        return false;
      default:
        this.failAttempt(SESSION_POLL_ERROR);
        return true;
    }
  }

  private completeLogin(apiKey: string): void {
    this.stopAttempt();

    this.session
      .login(apiKey)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (profile) => {
          if (profile) {
            this.errorSignal.set(null);
            this.statusSignal.set('idle');
            void this.router.navigateByUrl('/chat');
          } else {
            this.failLogin();
          }
        },
        error: () => this.failLogin(),
      });
  }

  private failLogin(): void {
    this.statusSignal.set('error');
    this.errorSignal.set(LOGIN_FAILED_ERROR);
  }

  private failAttempt(message: string): void {
    this.stopAttempt();
    this.statusSignal.set('error');
    this.errorSignal.set(message);
  }

  private stopAttempt(): void {
    this.attempt?.unsubscribe();
    this.attempt = undefined;

    if (this.pollTimer !== undefined) {
      clearTimeout(this.pollTimer);
      this.pollTimer = undefined;
    }
    if (this.expiryTimer !== undefined) {
      clearTimeout(this.expiryTimer);
      this.expiryTimer = undefined;
    }
  }

  private openDeepLink(url: string): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
