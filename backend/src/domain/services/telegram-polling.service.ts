import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import type { Bot } from 'grammy';
import { PrismaService } from '../../prisma/prisma.service.js';
import { createTelegramBot } from './telegram-bot.factory.js';
import { TelegramBridgeService } from './telegram-bridge.service.js';
import { getTelegramReceiveMode } from './telegram-receive-mode.js';

/** Telegram long-polling request timeout (seconds). */
export const TELEGRAM_POLLING_TIMEOUT_SECONDS = 30;

/** Delay before retrying after a failed getUpdates call. */
export const TELEGRAM_POLLING_RETRY_DELAY_MS = 3000;

/** Update kinds the bridge knows how to handle. */
export const TELEGRAM_POLLING_ALLOWED_UPDATES = [
  'message',
  'callback_query',
] as const;

interface PollingLoop {
  token: string;
  controller: AbortController;
}

/**
 * Receives Telegram updates via long polling (`getUpdates`) when
 * `TELEGRAM_RECEIVE_MODE=polling`. Every Bot API call goes through the same
 * `createTelegramBot` factory as webhook sync and outgoing messages, so
 * `TELEGRAM_PROXY_URL` is honored automatically.
 *
 * In webhook mode this service is a no-op: `TelegramWebhookService` keeps
 * managing `setWebhook`/`deleteWebhook` as before.
 */
@Injectable()
export class TelegramPollingService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(TelegramPollingService.name);
  private readonly loops = new Map<string, PollingLoop>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly bridge: TelegramBridgeService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (getTelegramReceiveMode() !== 'polling') {
      return;
    }

    let bots: Array<{ id: string; botToken: string; webhookSecret: string }>;
    try {
      bots = await this.prisma.telegramBot.findMany({
        where: { isActive: true },
        select: { id: true, botToken: true, webhookSecret: true },
      });
    } catch (err: unknown) {
      this.logger.error(
        `Failed to load active Telegram bots for polling: ${this.errorDetail(err)}`,
      );
      return;
    }

    this.logger.log(
      `Telegram receive mode: polling (${bots.length} active bot(s), long polling via Telegram Bot API)`,
    );
    for (const bot of bots) {
      this.startLoop(bot.id, bot.botToken, bot.webhookSecret);
    }
  }

  onModuleDestroy(): void {
    for (const botId of this.loops.keys()) {
      this.stopLoop(botId);
    }
  }

  /**
   * Starts or stops polling for one bot after CRUD changes. Mirrors the
   * active/inactive contract of `TelegramWebhookService.syncById`.
   */
  async syncById(botId: string): Promise<void> {
    if (getTelegramReceiveMode() !== 'polling') {
      return;
    }

    const row = await this.prisma.telegramBot.findUnique({
      where: { id: botId },
      select: { botToken: true, webhookSecret: true, isActive: true },
    });
    if (!row) {
      this.stopLoop(botId);
      return;
    }

    if (!row.isActive) {
      this.stopLoop(botId);
      await this.deleteWebhookBestEffort(
        row.botToken,
        `polling sync (${botId})`,
        botId,
      );
      return;
    }

    this.startLoop(botId, row.botToken, row.webhookSecret);
  }

  /**
   * Stops any polling loop bound to the deleted bot's token and removes its
   * Telegram webhook (a bot deleted in polling mode may have been switched
   * from webhook mode earlier).
   */
  async unregisterByToken(botToken: string): Promise<void> {
    if (getTelegramReceiveMode() !== 'polling') {
      return;
    }

    for (const [botId, loop] of this.loops) {
      if (loop.token === botToken) {
        this.stopLoop(botId);
      }
    }
    await this.deleteWebhookBestEffort(botToken, 'polling unregister');
  }

  private startLoop(botId: string, token: string, secret: string): void {
    const existing = this.loops.get(botId);
    if (existing && existing.token === token) {
      return;
    }
    if (existing) {
      this.stopLoop(botId);
    }

    let bot: Bot;
    try {
      bot = this.createBot(token, `long polling (${botId})`);
    } catch (err: unknown) {
      this.logger.error(
        `Failed to create Telegram bot for polling ${botId}: ${this.errorDetail(err)}`,
      );
      return;
    }

    const controller = new AbortController();
    this.loops.set(botId, { token, controller });
    void this.runLoop(botId, bot, secret, controller);
  }

  private stopLoop(botId: string): void {
    const loop = this.loops.get(botId);
    if (!loop) {
      return;
    }
    this.loops.delete(botId);
    loop.controller.abort();
    this.logger.log(`Telegram long polling stopped for bot ${botId}`);
  }

  private async runLoop(
    botId: string,
    bot: Bot,
    secret: string,
    controller: AbortController,
  ): Promise<void> {
    const { signal } = controller;

    try {
      // Preserve pending updates so they are delivered by the first getUpdates
      // call after switching from webhook mode.
      await bot.api.deleteWebhook(
        undefined,
        signal as unknown as Parameters<Bot['api']['deleteWebhook']>[1],
      );
      this.logger.log(
        `Telegram long polling started for bot ${botId} (webhook removed, pending updates preserved)`,
      );
    } catch (err: unknown) {
      if (signal.aborted) {
        return;
      }
      this.logger.warn(
        `Telegram deleteWebhook before polling failed for bot ${botId}: ${this.errorDetail(err)}; continuing polling`,
      );
    }

    let offset: number | undefined;

    while (!signal.aborted) {
      try {
        const updates = await bot.api.getUpdates(
          {
            ...(offset !== undefined ? { offset } : {}),
            timeout: TELEGRAM_POLLING_TIMEOUT_SECONDS,
            allowed_updates: TELEGRAM_POLLING_ALLOWED_UPDATES,
          },
          signal as unknown as Parameters<Bot['api']['getUpdates']>[1],
        );

        for (const update of updates) {
          offset = update.update_id + 1;
          if (signal.aborted) {
            break;
          }
          try {
            const handled = await this.bridge.handleUpdate(
              botId,
              update,
              secret,
            );
            if (!handled) {
              this.logger.warn(
                `Polled update ${update.update_id} for bot ${botId} was not handled (bot deleted or secret mismatch)`,
              );
            }
          } catch (err: unknown) {
            this.logger.error(
              `Failed to handle polled update ${update.update_id} for bot ${botId}: ${this.errorDetail(err)}`,
            );
          }
        }
      } catch (err: unknown) {
        if (signal.aborted) {
          break;
        }
        this.logger.warn(
          `Telegram long polling error for bot ${botId}: ${this.errorDetail(err)}; retrying in ${TELEGRAM_POLLING_RETRY_DELAY_MS}ms`,
        );
        await this.abortableDelay(TELEGRAM_POLLING_RETRY_DELAY_MS, signal);
      }
    }
  }

  private async deleteWebhookBestEffort(
    token: string,
    context: string,
    botId?: string,
  ): Promise<void> {
    try {
      const bot = this.createBot(token, context);
      await bot.api.deleteWebhook();
      if (botId) {
        this.logger.log(`Webhook removed for bot ${botId} (polling mode)`);
      }
    } catch (err: unknown) {
      this.logger.error(
        `Webhook removal failed${botId ? ` for bot ${botId}` : ''}: ${this.errorDetail(err)}`,
      );
    }
  }

  private abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise<void>((resolve) => {
      if (signal.aborted) {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = (): void => {
        clearTimeout(timer);
        resolve();
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  private errorDetail(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
  }

  /**
   * Factory method (protected for testability). Uses the shared factory so
   * `TELEGRAM_PROXY_URL` applies to long polling just like webhook sync.
   */
  protected createBot(token: string, context: string): Bot {
    return createTelegramBot(token, context);
  }
}
