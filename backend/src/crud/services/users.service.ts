import { Injectable } from '@nestjs/common';
import { ForbiddenError, NotFoundError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { parseOrThrow } from '../../errors/zod-parse.js';
import type { ApiKey, User } from '../../generated/prisma/client.js';
import { Role } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { roleSchema } from '../../schemas/role.schema.js';
import { requireBoolean } from '../crud.service.js';
import {
  AdminUserDto,
  AdminUserListDto,
  UpdateAdminUserRequestDto,
} from '../dto/admin-user.dto.js';
import { ApiKeysService } from './api-keys.service.js';

/** User row joined with its API keys. */
type UserWithKeys = User & { apiKeys: ApiKey[] };

/** CRUD of the user accounts, for administrators. */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly apiKeys: ApiKeysService,
  ) {}

  /** All accounts with their (masked) keys. */
  async list(): Promise<AdminUserListDto> {
    const users = await this.findWithKeys({});

    return {
      items: users.map((user) => this.toAdminDto(user)),
      total: users.length,
    };
  }

  async get(id: string): Promise<AdminUserDto> {
    return this.toAdminDto(await this.findOneWithKeys(id));
  }

  /** Activates/deactivates an account and/or changes its role. */
  async update(
    id: string,
    dto: UpdateAdminUserRequestDto,
  ): Promise<AdminUserDto> {
    const existing = await this.findOneWithKeys(id);
    const data: { isActive?: boolean; role?: Role } = {};

    if (dto.isActive !== undefined) {
      data.isActive = requireBoolean(dto.isActive, 'isActive');
    }
    if (dto.role !== undefined) {
      data.role = parseOrThrow(
        roleSchema,
        dto.role,
        ERROR_CODES.USER_ROLE_INVALID,
      );
    }

    const user = await this.prisma.user.update({
      where: { id: existing.id },
      data,
      include: { apiKeys: { orderBy: { createdAt: 'asc' } } },
    });

    return this.toAdminDto(user);
  }

  /**
   * Deletes the account; its keys are removed by the cascade relation. An
   * admin cannot remove the very account they are authenticated with.
   */
  async remove(id: string, actorId?: string): Promise<void> {
    const existing = await this.findOneWithKeys(id);
    if (actorId !== undefined && existing.id === actorId) {
      throw new ForbiddenError(
        ERROR_CODES.USER_SELF_DELETE_FORBIDDEN,
        ERROR_MESSAGES.USER_SELF_DELETE_FORBIDDEN,
      );
    }
    await this.prisma.user.delete({ where: { id: existing.id } });
  }

  private toAdminDto(user: UserWithKeys): AdminUserDto {
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      telegramBotId: user.telegramBotId ?? null,
      createdAt: user.createdAt.toISOString(),
      apiKeys: user.apiKeys.map((key) => this.apiKeys.toDto(key)),
    } satisfies AdminUserDto;
  }

  private async findOneWithKeys(id: string): Promise<UserWithKeys> {
    const users = await this.findWithKeys({ id });
    if (!users[0]) {
      throw new NotFoundError(
        ERROR_CODES.USER_NOT_FOUND,
        ERROR_MESSAGES.USER_NOT_FOUND,
      );
    }

    return users[0];
  }

  private findWithKeys(where: { id?: string }): Promise<UserWithKeys[]> {
    return this.prisma.user.findMany({
      where,
      include: { apiKeys: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'asc' },
    });
  }
}
