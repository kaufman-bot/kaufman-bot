import { ApiProperty } from '@nestjs/swagger';

/**
 * Public availability of Telegram login: `enabled` is true only when an
 * active AUTH or MIXED bot with a username is flagged as the single login bot.
 */
export class TelegramLoginConfigDto {
  @ApiProperty({
    description:
      'Whether Telegram login is currently available (an active login bot is configured)',
  })
  enabled: boolean;

  @ApiProperty({
    description: 'Display name of the active login bot, or null',
    nullable: true,
    type: String,
  })
  botName: string | null;

  @ApiProperty({
    description: 'Telegram username of the active login bot, or null',
    nullable: true,
    type: String,
  })
  botUsername: string | null;

  constructor(partial: Partial<TelegramLoginConfigDto> = {}) {
    Object.assign(this, partial);
  }
}

/**
 * Response of POST /auth/telegram/sessions: the one-time raw hash (never
 * stored — only its SHA-256 digest is persisted) and the deep-link that
 * carries it to the active login bot.
 */
export class TelegramLoginSessionCreatedDto {
  @ApiProperty({
    description:
      'One-time raw login hash to poll GET /auth/telegram/sessions/:hash with',
  })
  hash: string;

  @ApiProperty({
    description:
      'Absolute t.me deep-link to the active login bot with the hash as the start parameter',
    example: 'https://t.me/my_auth_bot?start=abc123',
  })
  url: string;

  @ApiProperty({
    description: 'Telegram username of the bot the session is bound to',
  })
  botUsername: string;

  @ApiProperty({
    description: 'When the login session expires (ISO-8601)',
    format: 'date-time',
  })
  expiresAt: string;

  constructor(partial: Partial<TelegramLoginSessionCreatedDto> = {}) {
    Object.assign(this, partial);
  }
}

/**
 * Response of GET /auth/telegram/sessions/:hash: the browser polls with its
 * raw hash and receives the issued API key secret exactly once (`CONFIRMED`).
 */
export class TelegramLoginSessionStatusDto {
  @ApiProperty({
    description:
      'Session status; EXPIRED is computed from expiresAt and never stored',
    enum: ['PENDING', 'CONFIRMED', 'CONSUMED', 'EXPIRED'],
  })
  status: 'PENDING' | 'CONFIRMED' | 'CONSUMED' | 'EXPIRED';

  @ApiProperty({
    description:
      'Issued API key secret, present only in the first CONFIRMED response',
    required: false,
  })
  apiKey?: string;

  constructor(partial: Partial<TelegramLoginSessionStatusDto> = {}) {
    Object.assign(this, partial);
  }
}
