import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { TELEGRAM_LOGIN_KEY_NAME } from '../../constants/auth.constants.js';
import { ApiKeysService } from '../../crud/services/api-keys.service.js';
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import {
  Role,
  TelegramLoginSessionStatus,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { createHashFromString } from '../../utils/createHashFromString.js';
import { hashPassword } from '../../utils/hashPassword.js';
import {
  TelegramLoginConfigDto,
  TelegramLoginSessionCreatedDto,
  TelegramLoginSessionStatusDto,
} from '../dto/telegram-login.dto.js';

/** Login session lifetime (minutes). */
const SESSION_TTL_MINUTES = 10;

/** Result of a successful bot-side login confirmation. */
export interface TelegramLoginResult {
  userId: string;
  apiKeyId: string;
}

/**
 * Use-case service for logging in via the active Telegram login bot:
 * the public browser config, one-time session creation and polling (issued
 * key revealed exactly once), and the bot-side confirmation transaction that
 * links/creates the USER account and issues its API key.
 */
@Injectable()
export class TelegramLoginService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly apiKeys: ApiKeysService,
  ) {}

  /** Public availability of Telegram login and the active bot data. */
  async getConfig(): Promise<TelegramLoginConfigDto> {
    const bot = await this.findActiveLoginBot();
    if (!bot || !bot.botUsername) {
      return new TelegramLoginConfigDto({
        enabled: false,
        botName: null,
        botUsername: null,
      });
    }
    return new TelegramLoginConfigDto({
      enabled: true,
      botName: bot.name,
      botUsername: bot.botUsername,
    });
  }

  /**
   * Creates a browser login session bound to the active login bot. Only the
   * SHA-256 digest of the raw hash is stored; the deep-link carries the raw
   * one-time hash to the bot.
   */
  async createSession(): Promise<TelegramLoginSessionCreatedDto> {
    const bot = await this.findActiveLoginBot();
    if (!bot || !bot.botUsername) {
      throw new ValidationError(
        ERROR_CODES.TELEGRAM_LOGIN_UNAVAILABLE,
        ERROR_MESSAGES.TELEGRAM_LOGIN_UNAVAILABLE,
      );
    }

    const rawHash = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MINUTES * 60_000);
    await this.prisma.telegramLoginSession.create({
      data: {
        hash: createHashFromString(rawHash),
        botId: bot.id,
        expiresAt,
      },
    });

    return new TelegramLoginSessionCreatedDto({
      hash: rawHash,
      url: `https://t.me/${bot.botUsername}?start=${rawHash}`,
      botUsername: bot.botUsername,
      expiresAt: expiresAt.toISOString(),
    });
  }

  /**
   * Polls a login session by its raw hash. The first poll after bot
   * confirmation atomically flips CONFIRMED → CONSUMED and returns the API
   * key secret; subsequent polls and concurrent losers get CONSUMED without
   * a key.
   */
  async getSessionStatus(
    rawHash: string,
  ): Promise<TelegramLoginSessionStatusDto> {
    const digest = createHashFromString(rawHash);
    const row = await this.prisma.telegramLoginSession.findUnique({
      where: { hash: digest },
    });
    if (!row) {
      throw new NotFoundError(
        ERROR_CODES.TELEGRAM_LOGIN_SESSION_NOT_FOUND,
        ERROR_MESSAGES.TELEGRAM_LOGIN_SESSION_NOT_FOUND,
      );
    }

    if (row.status === TelegramLoginSessionStatus.CONSUMED) {
      return new TelegramLoginSessionStatusDto({ status: 'CONSUMED' });
    }

    const now = new Date();
    if (row.expiresAt.getTime() <= now.getTime()) {
      return new TelegramLoginSessionStatusDto({ status: 'EXPIRED' });
    }

    if (row.status === TelegramLoginSessionStatus.PENDING) {
      return new TelegramLoginSessionStatusDto({ status: 'PENDING' });
    }

    const consumed = await this.prisma.telegramLoginSession.updateMany({
      where: {
        hash: digest,
        status: TelegramLoginSessionStatus.CONFIRMED,
      },
      data: {
        status: TelegramLoginSessionStatus.CONSUMED,
        consumedAt: now,
      },
    });
    if (consumed.count !== 1 || !row.apiKeyId) {
      return new TelegramLoginSessionStatusDto({ status: 'CONSUMED' });
    }

    const apiKey = await this.prisma.apiKey.findUnique({
      where: { id: row.apiKeyId },
    });
    if (!apiKey) {
      return new TelegramLoginSessionStatusDto({ status: 'CONSUMED' });
    }

    return new TelegramLoginSessionStatusDto({
      status: 'CONFIRMED',
      apiKey: apiKey.key,
    });
  }

  /**
   * Confirms a login session from the bot (`/start <hash>`) in a single
   * transaction: the session must be PENDING, unexpired and bound to this
   * bot; the Telegram identity is resolved to an active USER (created on
   * first login), a fresh API key is issued and, when the user has no
   * Telegram target yet, the chat is bound to this bot. Any failure rolls
   * the whole transaction back.
   */
  async confirmLogin(
    botId: string,
    rawHash: string,
    telegramUserId: string,
    chatId: string,
  ): Promise<TelegramLoginResult> {
    const digest = createHashFromString(rawHash);
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const confirmed = await tx.telegramLoginSession.updateMany({
        where: {
          hash: digest,
          botId,
          status: TelegramLoginSessionStatus.PENDING,
          expiresAt: { gt: now },
        },
        data: {
          status: TelegramLoginSessionStatus.CONFIRMED,
          confirmedAt: now,
        },
      });
      if (confirmed.count === 0) {
        throw new ValidationError(
          ERROR_CODES.TELEGRAM_LOGIN_SESSION_NOT_FOUND,
          ERROR_MESSAGES.TELEGRAM_LOGIN_SESSION_NOT_FOUND,
        );
      }

      const identity = await tx.telegramAuthIdentity.findUnique({
        where: { telegramUserId },
        include: { user: true },
      });

      let userId: string;
      if (identity) {
        if (!identity.user.isActive) {
          throw new ForbiddenError(
            ERROR_CODES.TELEGRAM_LOGIN_UNAVAILABLE,
            ERROR_MESSAGES.TELEGRAM_LOGIN_UNAVAILABLE,
          );
        }
        userId = identity.userId;
        if (identity.user.telegramBotId === null) {
          await tx.user.update({
            where: { id: userId },
            data: { telegramBotId: botId, telegramChatId: chatId },
          });
        }
      } else {
        const user = await tx.user.create({
          data: {
            email: `telegram-${telegramUserId}@telegram.local`,
            password: hashPassword(randomBytes(32).toString('hex')),
            role: Role.USER,
            isActive: true,
            telegramBotId: botId,
            telegramChatId: chatId,
          },
        });
        userId = user.id;
        await tx.telegramAuthIdentity.create({
          data: { telegramUserId, userId },
        });
      }

      const apiKey = await this.apiKeys.createForUser(
        userId,
        { name: TELEGRAM_LOGIN_KEY_NAME },
        tx,
      );
      await tx.telegramLoginSession.update({
        where: { hash: digest },
        data: { userId, apiKeyId: apiKey.id },
      });

      return { userId, apiKeyId: apiKey.id };
    });
  }

  private findActiveLoginBot(): Promise<{
    id: string;
    name: string;
    botUsername: string | null;
  } | null> {
    return this.prisma.telegramBot.findFirst({
      where: {
        isLoginActive: true,
        isActive: true,
        pluginType: { in: ['AUTH', 'MIXED'] },
        botUsername: { not: null },
      },
      select: { id: true, name: true, botUsername: true },
    });
  }
}
