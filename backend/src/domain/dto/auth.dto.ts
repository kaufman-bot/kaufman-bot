import { ApiProperty } from '@nestjs/swagger';
import { ApiKeySecretDto } from '../../crud/dto/api-key.dto.js';

/** User part of the auth profile response. */
export class AuthProfileUserDto {
  @ApiProperty({ description: 'User id', example: 'ckx0...cuid' })
  id: string;

  @ApiProperty({ description: 'E-mail', example: 'admin@kaufman.bot' })
  email: string;

  @ApiProperty({ enum: ['USER', 'ADMIN', 'GUEST'] })
  role: string;

  @ApiProperty({ description: 'Whether the user account is active' })
  isActive: boolean;

  @ApiProperty({
    description:
      'IANA time zone of the user (e.g. Europe/Moscow), null when not set',
    nullable: true,
    type: String,
  })
  timezone: string | null;

  @ApiProperty({
    description: 'Active language of the user',
    enum: ['en', 'ru'],
    example: 'en',
  })
  language: string;

  @ApiProperty({
    description:
      'ID of the Telegram bot target (null when target is mock-server)',
    nullable: true,
    type: String,
  })
  telegramBotId: string | null;

  @ApiProperty({
    description:
      'Name of the assigned Telegram bot (null when target is mock-server)',
    nullable: true,
    type: String,
  })
  telegramBotName: string | null;
}

/** API-key part of the auth profile response (the secret itself is masked). */
export class AuthProfileApiKeyDto {
  @ApiProperty({ description: 'API key id', example: 'cky0...cuid' })
  id: string;

  @ApiProperty({
    description: 'Masked key value',
    example: 'abcd1234…',
  })
  key: string;

  @ApiProperty({ description: 'Key name', example: 'Default admin key' })
  name: string;

  @ApiProperty({ description: 'Whether the key is active' })
  isActive: boolean;

  @ApiProperty({
    description: 'Expiration (ISO-8601) or null when the key never expires',
    nullable: true,
    type: String,
  })
  expiresAt: string | null;
}

/** Response of GET /auth/me — the identity behind the presented API key. */
export class AuthProfileDto {
  @ApiProperty({ type: AuthProfileUserDto })
  user: AuthProfileUserDto;

  @ApiProperty({ type: AuthProfileApiKeyDto })
  apiKey: AuthProfileApiKeyDto;
}

/** Request body of POST /auth/register. */
export class RegisterRequestDto {
  @ApiProperty({
    description: 'E-mail of the new account, unique across the project',
    example: 'user@example.com',
  })
  email: string;

  @ApiProperty({
    description: 'Password, at least 8 characters (stored as a scrypt hash)',
    example: 'super-secret-123',
    minLength: 8,
  })
  password: string;
}

/** Request body of POST /auth/login. */
export class LoginRequestDto {
  @ApiProperty({
    description: 'API key to authenticate the session',
    example: 'sk-admin-default-key-change-me',
  })
  apiKey: string;
}

/** Request body of PATCH /auth/me — self-service profile update. */
export class UpdateProfileRequestDto {
  @ApiProperty({
    required: false,
    description:
      'IANA time zone (e.g. Europe/Moscow) or null to clear the stored one',
    nullable: true,
    type: String,
    example: 'Europe/Moscow',
  })
  timezone?: string | null;

  @ApiProperty({
    required: false,
    description: 'Active language; omit to keep the stored one',
    enum: ['en', 'ru'],
    nullable: true,
    type: String,
    example: 'ru',
  })
  language?: string | null;
}

/**
 * Response of POST /auth/register: the created account plus its first API
 * key. The key secret is revealed only here.
 */
export class AuthRegisterDto {
  @ApiProperty({ type: AuthProfileUserDto })
  user: AuthProfileUserDto;

  @ApiProperty({ type: ApiKeySecretDto })
  apiKey: ApiKeySecretDto;
}
