/**
 * Port through which the crud zone triggers Telegram webhook maintenance
 * without depending on the domain bridge (design D2: crud → domain is
 * forbidden, domain → crud is allowed). The production implementation is the
 * domain TelegramWebhookService, bound to the token in AppModule via
 * `useExisting` — mirrors the TelegramSender interface pattern.
 */
export interface BotWebhookSyncPort {
  /**
   * Best-effort webhook registration/removal for the bot with this id (set
   * or delete depending on isActive). Fire-and-forget by contract: a
   * Telegram network error never propagates to the caller.
   */
  syncById(botId: string): Promise<void>;

  /**
   * Best-effort webhook removal for the raw token of an already deleted bot
   * (the row is gone, but Telegram still holds the webhook).
   */
  unregisterByToken(botToken: string): Promise<void>;
}

/** DI token binding {@link BotWebhookSyncPort} to its domain implementation. */
export const BOT_WEBHOOK_SYNC_PORT = Symbol('BOT_WEBHOOK_SYNC_PORT');
