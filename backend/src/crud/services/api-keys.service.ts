import { Injectable } from '@nestjs/common';
import { MASK_LENGTH } from '../../constants/api-key.constants.js';
import { ForbiddenError, NotFoundError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { parseOrThrow } from '../../errors/zod-parse.js';
import type { ApiKey, Prisma, User } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { apiKeyExpiresAtSchema } from '../../schemas/api-key-expires-at.schema.js';
import { apiKeyNameSchema } from '../../schemas/api-key-name.schema.js';
import { generateApiKey } from '../../utils/generateApiKey.js';
import { requireBoolean } from '../crud.service.js';
import {
  ApiKeyDto,
  ApiKeyListDto,
  ApiKeySecretDto,
  CreateApiKeyRequestDto,
  UpdateApiKeyRequestDto,
} from '../dto/api-key.dto.js';

/** Reason why a key lookup failed (null = some check failed). */
export type KeyRejectionReason =
  'not_found' | 'inactive_key' | 'expired_key' | 'inactive_user';

/** Result of a successful active-key lookup (key + owning user). */
export interface ActiveApiKey {
  apiKey: ApiKey;
  user: User;
}

/** Result of a key lookup: either success or the reason it failed. */
export type KeyLookupResult =
  | { status: 'active'; value: ActiveApiKey }
  | { status: 'rejected'; reason: KeyRejectionReason };

/**
 * Issues and manages the API keys of a user. The secret is generated
 * server-side and revealed only in the create response.
 */
@Injectable()
export class ApiKeysService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Looks up an API key by its secret and validates that it is active,
   * not expired, and owned by an active user. Returns a result that
   * distinguishes success from each rejection reason.
   */
  async findActiveByKey(key: string): Promise<KeyLookupResult> {
    const apiKey = await this.prisma.apiKey.findUnique({
      where: { key },
      include: { user: true },
    });

    if (!apiKey) {
      return { status: 'rejected', reason: 'not_found' };
    }
    if (!apiKey.isActive) {
      return { status: 'rejected', reason: 'inactive_key' };
    }
    if (apiKey.expiresAt && apiKey.expiresAt.getTime() <= Date.now()) {
      return { status: 'rejected', reason: 'expired_key' };
    }
    if (!apiKey.user.isActive) {
      return { status: 'rejected', reason: 'inactive_user' };
    }

    return { status: 'active', value: { apiKey, user: apiKey.user } };
  }

  /**
   * Creates a key for the user and returns it with the secret revealed.
   * An optional transaction client lets callers issue the key atomically
   * with their own workflow (Telegram login confirmation).
   */
  async createForUser(
    userId: string,
    dto: CreateApiKeyRequestDto,
    tx?: Prisma.TransactionClient,
  ): Promise<ApiKeySecretDto> {
    const created = await (tx ?? this.prisma).apiKey.create({
      data: {
        key: generateApiKey(),
        name: parseOrThrow(
          apiKeyNameSchema,
          dto.name,
          ERROR_CODES.API_KEY_NAME_REQUIRED,
        ),
        userId,
        isActive: dto.isActive ?? true,
        expiresAt: parseOrThrow(
          apiKeyExpiresAtSchema,
          dto.expiresAt,
          ERROR_CODES.API_KEY_EXPIRES_AT_INVALID,
        ),
      },
    });

    return this.toSecretDto(created);
  }

  /** All keys of the user, secrets masked. */
  async listForUser(userId: string): Promise<ApiKeyListDto> {
    const keys = await this.prisma.apiKey.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });

    return { items: keys.map((key) => this.toDto(key)), total: keys.length };
  }

  /** Renames / (de)activates / re-expires a key owned by the user. */
  async updateForUser(
    userId: string,
    keyId: string,
    dto: UpdateApiKeyRequestDto,
  ): Promise<ApiKeyDto> {
    const key = await this.findOwned(userId, keyId);
    const data: { name?: string; isActive?: boolean; expiresAt?: Date | null } =
      {};

    if (dto.name !== undefined) {
      data.name = parseOrThrow(
        apiKeyNameSchema,
        dto.name,
        ERROR_CODES.API_KEY_NAME_REQUIRED,
      );
    }
    if (dto.isActive !== undefined) {
      data.isActive = requireBoolean(dto.isActive, 'isActive');
    }
    if (dto.expiresAt !== undefined) {
      data.expiresAt = parseOrThrow(
        apiKeyExpiresAtSchema,
        dto.expiresAt,
        ERROR_CODES.API_KEY_EXPIRES_AT_INVALID,
      );
    }

    const updated = await this.prisma.apiKey.update({
      where: { id: key.id },
      data,
    });

    return this.toDto(updated);
  }

  /** Permanently removes a key owned by the user. */
  async deleteForUser(userId: string, keyId: string): Promise<void> {
    const key = await this.findOwned(userId, keyId);
    await this.prisma.apiKey.delete({ where: { id: key.id } });
  }

  /** Leaves only the leading characters of the secret visible. */
  mask(key: string): string {
    return `${key.slice(0, MASK_LENGTH)}…`;
  }

  toDto(key: ApiKey): ApiKeyDto {
    return {
      id: key.id,
      key: this.mask(key.key),
      name: key.name,
      isActive: key.isActive,
      expiresAt: key.expiresAt?.toISOString() ?? null,
    } satisfies ApiKeyDto;
  }

  toSecretDto(key: ApiKey): ApiKeySecretDto {
    return {
      id: key.id,
      key: key.key,
      name: key.name,
      isActive: key.isActive,
      expiresAt: key.expiresAt?.toISOString() ?? null,
    } satisfies ApiKeySecretDto;
  }

  private async findOwned(userId: string, keyId: string): Promise<ApiKey> {
    const key = await this.prisma.apiKey.findUnique({ where: { id: keyId } });

    if (!key) {
      throw new NotFoundError(
        ERROR_CODES.API_KEY_NOT_FOUND,
        ERROR_MESSAGES.API_KEY_NOT_FOUND,
      );
    }
    if (key.userId !== userId) {
      throw new ForbiddenError(
        ERROR_CODES.API_KEY_NOT_OWNED,
        ERROR_MESSAGES.API_KEY_NOT_OWNED,
      );
    }

    return key;
  }
}
