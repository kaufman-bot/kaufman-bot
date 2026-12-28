import { Controller, Get, Param, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { ApiErrorDto } from '../../crud/dto/error.dto.js';
import {
  TelegramLoginConfigDto,
  TelegramLoginSessionCreatedDto,
  TelegramLoginSessionStatusDto,
} from '../dto/telegram-login.dto.js';
import { TelegramLoginService } from '../services/telegram-login.service.js';

/**
 * Public (no API-key guard) login endpoints for the Telegram login flow:
 * the browser asks whether login is available, creates a one-time session
 * and polls it until the bot confirms and the API key is handed out once.
 */
@ApiTags('auth')
@Controller('auth/telegram')
export class TelegramLoginController {
  constructor(private readonly login: TelegramLoginService) {}

  @Get()
  @ApiOperation({
    summary: 'Public Telegram login availability and active bot data',
  })
  @ApiOkResponse({ type: TelegramLoginConfigDto })
  config(): Promise<TelegramLoginConfigDto> {
    return this.login.getConfig();
  }

  @Post('sessions')
  @ApiOperation({
    summary: 'Create a one-time browser login session via Telegram',
  })
  @ApiCreatedResponse({
    type: TelegramLoginSessionCreatedDto,
    description: 'One-time hash, deep-link to the login bot and expiry',
  })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'No active login bot is configured',
  })
  createSession(): Promise<TelegramLoginSessionCreatedDto> {
    return this.login.createSession();
  }

  @Get('sessions/:hash')
  @ApiOperation({ summary: 'Poll a Telegram login session status' })
  @ApiParam({
    name: 'hash',
    type: String,
    description:
      'One-time raw login hash issued by POST /auth/telegram/sessions',
  })
  @ApiOkResponse({
    type: TelegramLoginSessionStatusDto,
    description:
      'Session status; the API key secret is returned once with CONFIRMED',
  })
  @ApiNotFoundResponse({
    type: ApiErrorDto,
    description: 'Unknown login hash',
  })
  status(@Param('hash') hash: string): Promise<TelegramLoginSessionStatusDto> {
    return this.login.getSessionStatus(hash);
  }
}
