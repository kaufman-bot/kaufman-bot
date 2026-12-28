import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import type { Observable } from 'rxjs';
import {
  catchError,
  finalize,
  firstValueFrom,
  of,
  tap,
  throwError,
} from 'rxjs';
import { describeApiError } from '../utils/api-error';
import { CrudDataSource } from './crud-data-source';

const API_V1 = '/api/v1';

/** Backend message fragment of `TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE` (400). */
const LOGIN_NOT_ELIGIBLE_MARKER = 'pluginType is AUTH';

/** Russian explanation for rejecting an ineligible login bot. */
export const LOGIN_NOT_ELIGIBLE_MESSAGE =
  'Активным ботом для входа может быть только включённый бот типа AUTH или MIXED с заполненным username.';

export type TelegramBotPluginType = 'CHAT' | 'AUTH' | 'MIXED';

export interface TelegramBot {
  id: string;
  name: string;
  botToken: string; // masked on read
  botUsername: string | null;
  isActive: boolean;
  pluginType: TelegramBotPluginType;
  isLoginActive: boolean;
  settings: Record<string, unknown> | null;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUser {
  id: string;
  email: string;
  role: string;
  isActive: boolean;
  /** Assigned Telegram bot target, or null when the user talks to the mock server. */
  telegramBotId?: string | null;
}

/**
 * Maps a bot write failure to a human-readable message: the backend's
 * eligibility rejection gets a Russian explanation instead of its English
 * text, everything else goes through `describeApiError`.
 */
export function describeTelegramBotError(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    const message = (error.error as { message?: unknown } | null)?.message;
    if (
      typeof message === 'string' &&
      message.includes(LOGIN_NOT_ELIGIBLE_MARKER)
    ) {
      return LOGIN_NOT_ELIGIBLE_MESSAGE;
    }
  }
  return describeApiError(error);
}

/**
 * Reactive data source of the caller-owned bots (crud zone, spec
 * generic-crud): the items/loading/error triplet and auto-reload after
 * writes come from CrudDataSource; every failure maps to a human-readable
 * Russian message (`describeApiError`).
 */
@Injectable({ providedIn: 'root' })
export class TelegramBotsSource extends CrudDataSource<TelegramBot> {
  private readonly http = inject(HttpClient);

  protected override mapError(error: unknown): string {
    return describeTelegramBotError(error);
  }

  protected override async write(
    operation: () => Promise<unknown>,
  ): Promise<void> {
    try {
      await super.write(operation);
    } catch (error) {
      throw new Error(describeTelegramBotError(error));
    }
  }

  protected async fetchItems(): Promise<TelegramBot[]> {
    return firstValueFrom(
      this.http.get<TelegramBot[]>(`${API_V1}/telegram/bots`),
    );
  }

  createBot(body: {
    name: string;
    botToken: string;
    botUsername?: string;
    settings?: Record<string, unknown> | null;
    isActive?: boolean;
    pluginType?: TelegramBotPluginType;
    isLoginActive?: boolean;
  }): Promise<void> {
    return this.write(() =>
      firstValueFrom(
        this.http.post<TelegramBot>(`${API_V1}/telegram/bots`, body),
      ),
    );
  }

  updateBot(
    id: string,
    body: Partial<{
      name: string;
      botToken: string;
      botUsername: string | null;
      isActive: boolean;
      pluginType: TelegramBotPluginType;
      isLoginActive: boolean;
      settings: Record<string, unknown> | null;
    }>,
  ): Promise<void> {
    return this.write(() =>
      firstValueFrom(
        this.http.patch<TelegramBot>(`${API_V1}/telegram/bots/${id}`, body),
      ),
    );
  }

  deleteBot(id: string): Promise<void> {
    return this.write(() =>
      firstValueFrom(this.http.delete<void>(`${API_V1}/telegram/bots/${id}`)),
    );
  }
}

/**
 * HTTP service for the per-user assignment of the bot that serves the user
 * (own bot or the mock server via `PUT /admin/users/:id/telegram-target`).
 */
@Injectable({ providedIn: 'root' })
export class TelegramBotsAdminService {
  private http = inject(HttpClient);

  /** Reactive list of all users (for target assignment). */
  readonly users = signal<AdminUser[]>([]);

  /** Per-user id of an in-flight target assignment (`true` = saving). */
  readonly savingTargets = signal<Record<string, boolean>>({});

  /** Per-user human-readable reason of the last failed target assignment. */
  readonly targetErrors = signal<Record<string, string | null>>({});

  fetchUsers(): void {
    this.http
      .get<{ items: AdminUser[] }>(`${API_V1}/admin/users`)
      .pipe(catchError(() => of({ items: [] })))
      .subscribe((res) => this.users.set(res.items));
  }

  /**
   * Assigns (or resets to mock-server) the user's Telegram bot. Returns the
   * request observable so the caller can decide what to do with the pending
   * row selection: on success the `users` list is patched in place (the
   * endpoint answers `200` with an empty body, so there is nothing to re-read),
   * on failure the mapped reason lands in `targetErrors` and the error is
   * rethrown for the caller to keep its choice.
   */
  setTarget(userId: string, telegramBotId: string | null): Observable<void> {
    this.savingTargets.update((s) => ({ ...s, [userId]: true }));

    return this.http
      .put<void>(`${API_V1}/admin/users/${userId}/telegram-target`, {
        telegramBotId,
      })
      .pipe(
        tap(() => {
          this.users.update((list) =>
            list.map((user) =>
              user.id === userId ? { ...user, telegramBotId } : user,
            ),
          );
          this.targetErrors.update((e) => ({ ...e, [userId]: null }));
        }),
        catchError((error: unknown) => {
          this.targetErrors.update((e) => ({
            ...e,
            [userId]: describeApiError(error),
          }));
          return throwError(() => error);
        }),
        finalize(() =>
          this.savingTargets.update((s) => ({ ...s, [userId]: false })),
        ),
      );
  }
}
