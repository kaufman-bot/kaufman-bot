import { Injectable } from '@nestjs/common';
import { DEFAULT_KEY_NAME } from '../../constants/auth.constants.js';
import { ApiKeysService } from '../../crud/services/api-keys.service.js';
import { ConflictError, UnauthorizedError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { parseOrThrow } from '../../errors/zod-parse.js';
import type { ApiKey, User } from '../../generated/prisma/client.js';
import { Role } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { apiKeySchema } from '../../schemas/api-key.schema.js';
import { emailSchema } from '../../schemas/email.schema.js';
import { languageSchema } from '../../schemas/language.schema.js';
import { passwordSchema } from '../../schemas/password.schema.js';
import { profileUserSchema } from '../../schemas/profile-user.schema.js';
import {
  timezoneErrorCode,
  timezoneSchema,
} from '../../schemas/timezone.schema.js';
import { hashPassword } from '../../utils/hashPassword.js';
import {
  AuthProfileDto,
  AuthProfileUserDto,
  AuthRegisterDto,
  LoginRequestDto,
  RegisterRequestDto,
  UpdateProfileRequestDto,
} from '../dto/auth.dto.js';

/**
 * Authentication use cases. Registration is a workflow (validate the
 * credentials, create the account, issue its first key) rather than a CRUD
 * operation, so it lives here and not in UsersService, which only manages
 * account rows.
 *
 * Input validation and value normalization run through the Zod schemas in
 * `src/schemas/` (`parseOrThrow` at the top of each public method); every
 * failure is a domain `AppError` — the HTTP status is picked by the global
 * filter, the message texts come from `error-messages.ts`.
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly apiKeys: ApiKeysService,
  ) {}

  /** Creates a USER account and its first API key (secret revealed once). */
  async register(dto: RegisterRequestDto): Promise<AuthRegisterDto> {
    const email = parseOrThrow(
      emailSchema,
      dto.email,
      ERROR_CODES.AUTH_EMAIL_INVALID,
    );
    const password = parseOrThrow(
      passwordSchema,
      dto.password,
      ERROR_CODES.AUTH_PASSWORD_TOO_SHORT,
    );

    if (await this.prisma.user.findUnique({ where: { email } })) {
      throw new ConflictError(
        ERROR_CODES.AUTH_EMAIL_TAKEN,
        ERROR_MESSAGES.AUTH_EMAIL_TAKEN,
      );
    }

    const user = await this.prisma.user.create({
      data: { email, password: hashPassword(password), role: Role.USER },
    });
    const apiKey = await this.apiKeys.createForUser(user.id, {
      name: DEFAULT_KEY_NAME,
    });

    return {
      user: await this.toProfile(user),
      apiKey,
    } satisfies AuthRegisterDto;
  }

  /**
   * Validates the supplied API key and returns the same profile contract as
   * GET /auth/me. Throws 401 when the key is missing, unknown, inactive,
   * expired, or owned by an inactive user.
   */
  async login(dto: LoginRequestDto): Promise<AuthProfileDto> {
    const key = parseOrThrow(
      apiKeySchema,
      dto.apiKey,
      ERROR_CODES.AUTH_API_KEY_REQUIRED,
    );

    const result = await this.apiKeys.findActiveByKey(key);
    if (result.status === 'rejected') {
      throw new UnauthorizedError(
        ERROR_CODES.AUTH_API_KEY_INVALID,
        ERROR_MESSAGES.AUTH_API_KEY_INVALID,
      );
    }

    return this.profileAsync(result.value.user, result.value.apiKey);
  }

  /**
   * Payload of GET /auth/me, built from the request the ApiKeyGuard has
   * already resolved (the key secret is masked by ApiKeysService.toDto).
   */
  profile(user: User, apiKey: ApiKey): AuthProfileDto {
    return {
      user: this.toProfileSync(user),
      apiKey: this.apiKeys.toDto(apiKey),
    } satisfies AuthProfileDto;
  }

  /**
   * Payload of GET /auth/me, built from the request the ApiKeyGuard has
   * already resolved. Enriches with Telegram bot name when target is set.
   */
  async profileAsync(user: User, apiKey: ApiKey): Promise<AuthProfileDto> {
    return {
      user: await this.toProfile(user),
      apiKey: this.apiKeys.toDto(apiKey),
    } satisfies AuthProfileDto;
  }

  /**
   * Self-service profile update for the owner of the presented API key.
   * Supports the optional IANA time zone and the active language: a non-empty
   * string is validated and stored, null clears the time zone, an absent field
   * leaves the stored value as is. Both fields are written in one update.
   */
  async updateProfile(
    user: User,
    apiKey: ApiKey,
    dto: UpdateProfileRequestDto,
  ): Promise<AuthProfileDto> {
    const parsedTimezone = parseOrThrow(
      timezoneSchema,
      dto.timezone,
      timezoneErrorCode,
    );
    const timezone =
      parsedTimezone === undefined ? user.timezone : parsedTimezone;
    const language = parseOrThrow(
      languageSchema(user.language),
      dto.language,
      ERROR_CODES.AUTH_LANGUAGE_UNSUPPORTED,
    );

    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: { timezone, language },
    });

    return this.profileAsync(updated, apiKey);
  }

  private toProfileSync(user: User): AuthProfileUserDto {
    return profileUserSchema.parse({
      ...user,
      telegramBotId: user.telegramBotId ?? null,
      telegramBotName: null,
    });
  }

  private async toProfile(user: User): Promise<AuthProfileUserDto> {
    let telegramBotName: string | null = null;
    if (user.telegramBotId) {
      const bot = await this.prisma.telegramBot.findUnique({
        where: { id: user.telegramBotId },
        select: { name: true },
      });
      telegramBotName = bot?.name ?? null;
    }
    return profileUserSchema.parse({
      ...user,
      telegramBotId: user.telegramBotId ?? null,
      telegramBotName,
    });
  }
}
