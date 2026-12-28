import { Logger } from '@nestjs/common';

/** Environment variable selecting how Telegram updates are received. */
export const TELEGRAM_RECEIVE_MODE_ENV = 'TELEGRAM_RECEIVE_MODE';

export type TelegramReceiveMode = 'webhook' | 'polling';

const logger = new Logger('TelegramReceiveMode');

/**
 * Reads the Telegram receive transport mode from the environment.
 *
 * - `webhook` (default): Telegram POSTs updates to the public webhook URL.
 * - `polling`: the backend pulls updates with `getUpdates` (works through
 *   `TELEGRAM_PROXY_URL` even when inbound Telegram connections are blocked).
 *
 * Unknown values fall back to `webhook` with a warning so a typo cannot take
 * the bot offline during bootstrap.
 */
export function getTelegramReceiveMode(): TelegramReceiveMode {
  const raw = process.env[TELEGRAM_RECEIVE_MODE_ENV]?.trim().toLowerCase();
  if (!raw || raw === 'webhook') {
    return 'webhook';
  }
  if (raw === 'polling' || raw === 'long-polling' || raw === 'long_polling') {
    return 'polling';
  }
  logger.warn(
    `Unsupported ${TELEGRAM_RECEIVE_MODE_ENV}="${raw}"; falling back to "webhook" (supported: "webhook", "polling")`,
  );
  return 'webhook';
}
