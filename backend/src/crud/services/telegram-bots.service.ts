import { Injectable } from '@nestjs/common';
import { NotFoundError, ValidationError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { parseOrThrow } from '../../errors/zod-parse.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { TelegramBotPluginType } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  botNameErrorCode,
  botNameSchema,
} from '../../schemas/bot-name.schema.js';
import { botPluginTypeSchema } from '../../schemas/bot-plugin-type.schema.js';
import { botSettingsSchema } from '../../schemas/bot-settings.schema.js';
import {
  botTokenErrorCode,
  botTokenSchema,
} from '../../schemas/bot-token.schema.js';
import { botUsernameSchema } from '../../schemas/bot-username.schema.js';
import { requireBoolean } from '../crud.service.js';
import {
  CreateTelegramBotRequestDto,
  TelegramBotDto,
  UpdateTelegramBotRequestDto,
} from '../dto/telegram-bots.dto.js';

/** Row shape Prisma returns for `telegram_bots`. */
type TelegramBotRow = {
  id: string;
  ownerId: string;
  name: string;
  botToken: string;
  botUsername: string | null;
  isActive: boolean;
  pluginType: TelegramBotPluginType;
  isLoginActive: boolean;
  settings: unknown;
  createdAt: Date;
  updatedAt: Date;
};

/**
 * Entity-CRUD over the `TelegramBot` table, scoped to the owning ADMIN
 * exactly like `ButtonPresetsService`: every read/update/delete filters by
 * `ownerId`, so a missing bot and a foreign bot are indistinguishable (both
 * 404). The raw `botToken` is stored verbatim but every DTO masks it; the
 * per-bot `webhookSecret` is never surfaced. Webhook registration is NOT
 * this service's concern (see `TelegramWebhookService` / the controller).
 */
@Injectable()
export class TelegramBotsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Creates a bot owned by `ownerId`; returns it with a masked token. */
  async create(
    ownerId: string,
    dto: CreateTelegramBotRequestDto,
  ): Promise<TelegramBotDto> {
    const name = parseOrThrow(botNameSchema, dto.name, botNameErrorCode);
    const botToken = parseOrThrow(
      botTokenSchema,
      dto.botToken,
      botTokenErrorCode,
    );
    const botUsername = parseOrThrow(
      botUsernameSchema,
      dto.botUsername,
      ERROR_CODES.TELEGRAM_BOT_USERNAME_TOO_LONG,
    );
    const pluginType =
      dto.pluginType !== undefined
        ? parseOrThrow(
            botPluginTypeSchema,
            dto.pluginType,
            ERROR_CODES.TELEGRAM_BOT_PLUGIN_TYPE_INVALID,
          )
        : ('CHAT' as const);
    const isActive = dto.isActive === false ? false : true;
    const isLoginActive =
      dto.isLoginActive !== undefined
        ? requireBoolean(dto.isLoginActive, 'isLoginActive')
        : false;
    if (
      isLoginActive &&
      !this.isLoginEligible({ pluginType, isActive, botUsername })
    ) {
      throw new ValidationError(
        ERROR_CODES.TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE,
        ERROR_MESSAGES.TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE,
      );
    }

    const data = {
      ownerId,
      name,
      botToken,
      ...(botUsername !== undefined && botUsername !== null
        ? { botUsername }
        : {}),
      ...(dto.settings !== undefined
        ? {
            settings: this.toSettingsInput(
              parseOrThrow(
                botSettingsSchema,
                dto.settings,
                ERROR_CODES.TELEGRAM_BOT_SETTINGS_INVALID,
              ),
            ),
          }
        : {}),
      isActive,
      pluginType,
      isLoginActive,
    };

    const row = isLoginActive
      ? await this.prisma.$transaction(async (tx) => {
          await tx.telegramBot.updateMany({
            where: { isLoginActive: true },
            data: { isLoginActive: false },
          });
          return tx.telegramBot.create({ data });
        })
      : await this.prisma.telegramBot.create({ data });

    return this.toDto(row);
  }

  /** Lists the caller's bots (masked tokens), most recently changed first. */
  async listForOwner(ownerId: string): Promise<TelegramBotDto[]> {
    const rows = await this.prisma.telegramBot.findMany({
      where: { ownerId },
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map((row) => this.toDto(row));
  }

  /** Reads a caller-owned bot; 404 on a missing OR foreign id. */
  async get(ownerId: string, id: string): Promise<TelegramBotDto> {
    const row = await this.prisma.telegramBot.findFirst({
      where: { id, ownerId },
    });
    if (!row) {
      throw new NotFoundError(
        ERROR_CODES.TELEGRAM_BOT_NOT_FOUND,
        ERROR_MESSAGES.TELEGRAM_BOT_NOT_FOUND,
      );
    }
    return this.toDto(row);
  }

  /**
   * Updates the caller-owned bot. Every field is optional; an empty body is a
   * 400, a missing OR foreign bot is a 404 (conditional `updateMany`, so the
   * two are not distinguishable). Returns the updated bot with a masked token.
   */
  async update(
    ownerId: string,
    id: string,
    dto: UpdateTelegramBotRequestDto,
  ): Promise<TelegramBotDto> {
    const data: {
      name?: string;
      botToken?: string;
      botUsername?: string | null;
      settings?: Prisma.NullableJsonNullValueInput | Prisma.InputJsonValue;
      isActive?: boolean;
      pluginType?: TelegramBotPluginType;
      isLoginActive?: boolean;
    } = {};

    if (dto.name !== undefined) {
      data.name = parseOrThrow(botNameSchema, dto.name, botNameErrorCode);
    }
    if (dto.botToken !== undefined) {
      data.botToken = parseOrThrow(
        botTokenSchema,
        dto.botToken,
        botTokenErrorCode,
      );
    }
    if (dto.botUsername !== undefined) {
      data.botUsername = parseOrThrow(
        botUsernameSchema,
        dto.botUsername,
        ERROR_CODES.TELEGRAM_BOT_USERNAME_TOO_LONG,
      );
    }
    if (dto.settings !== undefined) {
      data.settings = this.toSettingsInput(
        parseOrThrow(
          botSettingsSchema,
          dto.settings,
          ERROR_CODES.TELEGRAM_BOT_SETTINGS_INVALID,
        ),
      );
    }
    if (dto.isActive !== undefined) {
      data.isActive = requireBoolean(dto.isActive, 'isActive');
    }
    if (dto.pluginType !== undefined) {
      data.pluginType = parseOrThrow(
        botPluginTypeSchema,
        dto.pluginType,
        ERROR_CODES.TELEGRAM_BOT_PLUGIN_TYPE_INVALID,
      );
    }
    if (dto.isLoginActive !== undefined) {
      data.isLoginActive = requireBoolean(dto.isLoginActive, 'isLoginActive');
    }

    if (Object.keys(data).length === 0) {
      throw new ValidationError(
        ERROR_CODES.TELEGRAM_BOT_UPDATE_EMPTY,
        ERROR_MESSAGES.TELEGRAM_BOT_UPDATE_EMPTY,
      );
    }

    const existing = await this.prisma.telegramBot.findFirst({
      where: { id, ownerId },
    });
    if (!existing) {
      throw new NotFoundError(
        ERROR_CODES.TELEGRAM_BOT_NOT_FOUND,
        ERROR_MESSAGES.TELEGRAM_BOT_NOT_FOUND,
      );
    }

    const effectivePluginType = data.pluginType ?? existing.pluginType;
    const effectiveIsActive = data.isActive ?? existing.isActive;
    const effectiveBotUsername =
      data.botUsername !== undefined ? data.botUsername : existing.botUsername;
    const eligible = this.isLoginEligible({
      pluginType: effectivePluginType,
      isActive: effectiveIsActive,
      botUsername: effectiveBotUsername,
    });

    const requestedLoginActive = data.isLoginActive;
    if (requestedLoginActive === true) {
      if (!eligible) {
        throw new ValidationError(
          ERROR_CODES.TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE,
          ERROR_MESSAGES.TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE,
        );
      }
    } else if (
      requestedLoginActive === undefined &&
      !eligible &&
      existing.isLoginActive
    ) {
      // Turning the bot off, switching it to CHAT or clearing its username
      // must not leave it flagged as the active login bot.
      data.isLoginActive = false;
    }

    let updatedCount: number;
    if (requestedLoginActive === true) {
      updatedCount = await this.prisma.$transaction(async (tx) => {
        await tx.telegramBot.updateMany({
          where: { isLoginActive: true, id: { not: id } },
          data: { isLoginActive: false },
        });
        const result = await tx.telegramBot.updateMany({
          where: { id, ownerId },
          data,
        });
        return result.count;
      });
    } else {
      const updated = await this.prisma.telegramBot.updateMany({
        where: { id, ownerId },
        data,
      });
      updatedCount = updated.count;
    }
    if (updatedCount === 0) {
      throw new NotFoundError(
        ERROR_CODES.TELEGRAM_BOT_NOT_FOUND,
        ERROR_MESSAGES.TELEGRAM_BOT_NOT_FOUND,
      );
    }

    const row = await this.prisma.telegramBot.findFirst({
      where: { id, ownerId },
    });
    if (!row) {
      throw new NotFoundError(
        ERROR_CODES.TELEGRAM_BOT_NOT_FOUND,
        ERROR_MESSAGES.TELEGRAM_BOT_NOT_FOUND,
      );
    }
    return this.toDto(row);
  }

  /**
   * Deletes a caller-owned bot and returns its raw token so the caller can
   * best-effort unregister its webhook (the row is gone by then, so this is
   * the last chance to read the secret). 404 on a missing OR foreign id.
   */
  async remove(ownerId: string, id: string): Promise<{ botToken: string }> {
    const row = await this.prisma.telegramBot.findFirst({
      where: { id, ownerId },
      select: { botToken: true },
    });
    if (!row) {
      throw new NotFoundError(
        ERROR_CODES.TELEGRAM_BOT_NOT_FOUND,
        ERROR_MESSAGES.TELEGRAM_BOT_NOT_FOUND,
      );
    }
    await this.prisma.telegramBot.delete({ where: { id } });
    return { botToken: row.botToken };
  }

  /** Resolves the caller-owned bot's raw fields for webhook registration. */
  async findOwnedRaw(
    ownerId: string,
    id: string,
  ): Promise<{
    botToken: string;
    webhookSecret: string;
    isActive: boolean;
  } | null> {
    return this.prisma.telegramBot.findFirst({
      where: { id, ownerId },
      select: { botToken: true, webhookSecret: true, isActive: true },
    });
  }

  private isLoginEligible(input: {
    pluginType: TelegramBotPluginType;
    isActive: boolean;
    botUsername: string | null | undefined;
  }): boolean {
    return (
      (input.pluginType === 'AUTH' || input.pluginType === 'MIXED') &&
      input.isActive &&
      typeof input.botUsername === 'string' &&
      input.botUsername.length > 0
    );
  }

  private toSettingsInput(
    value: Record<string, unknown> | null,
  ): Prisma.NullableJsonNullValueInput | Prisma.InputJsonValue {
    if (value === null) {
      return Prisma.DbNull;
    }
    return value as unknown as Prisma.InputJsonValue;
  }

  private maskToken(token: string): string {
    if (token.length <= 10) {
      return '…';
    }
    return `${token.slice(0, 6)}…${token.slice(-4)}`;
  }

  private toDto(row: TelegramBotRow): TelegramBotDto {
    return new TelegramBotDto({
      id: row.id,
      name: row.name,
      botToken: this.maskToken(row.botToken),
      botUsername: row.botUsername,
      isActive: row.isActive,
      pluginType: row.pluginType,
      isLoginActive: row.isLoginActive,
      settings:
        row.settings && typeof row.settings === 'object'
          ? (row.settings as Record<string, unknown>)
          : null,
      ownerId: row.ownerId,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  }
}
