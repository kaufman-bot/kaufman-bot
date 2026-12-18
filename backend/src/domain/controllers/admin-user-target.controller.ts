import { Body, Controller, Param, Put, Req, UseGuards } from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { X_API_KEY } from '../../constants/api-key.constants.js';
import { ApiErrorDto } from '../../crud/dto/error.dto.js';
import { AdminGuard } from '../../guards/admin.guard.js';
import type { AuthenticatedRequest } from '../../guards/api-key.guard.js';
import { ApiKeyGuard, requireAuthUser } from '../../guards/api-key.guard.js';
import { SetTelegramTargetRequestDto } from '../dto/telegram-target.dto.js';
import { TelegramBindingService } from '../services/telegram-binding.service.js';

/**
 * Domain endpoint of the admin user zone (design D2): assigning/resetting a
 * user's Telegram bot target resolves bot ownership through the telegram
 * binding — business logic, so the route lives in the domain zone, while the
 * plain user CRUD (list/get/patch/delete) stays in
 * crud/controllers/admin-users.controller. Same route prefix and guard
 * envelope as the crud sibling — the public API is unchanged.
 */
@ApiTags('admin')
@Controller('admin/users')
@UseGuards(ApiKeyGuard, AdminGuard)
@ApiHeader({
  name: X_API_KEY,
  required: false,
  description: 'API key of an ADMIN account (?apiKey= also works).',
})
@ApiUnauthorizedResponse({ type: ApiErrorDto, description: 'No valid API key' })
@ApiForbiddenResponse({
  type: ApiErrorDto,
  description: 'Authenticated account is not an admin',
})
export class AdminUserTargetController {
  constructor(private readonly telegramBinding: TelegramBindingService) {}

  @Put(':id/telegram-target')
  @ApiOperation({
    summary: 'Assign or reset the Telegram bot target for a user',
    // Pinned: the operation moved from the crud controller to this domain
    // one, but the generated SDK and e2e call sites keep the original id
    // (design D6: the openapi contract stays 1:1).
    operationId: 'AdminUsersController_setTelegramTarget_v1',
  })
  @ApiParam({ name: 'id', description: 'User id' })
  @ApiOkResponse({ description: 'Target set (or reset to mock-server)' })
  @ApiNotFoundResponse({
    type: ApiErrorDto,
    description: 'User or bot not found / bot not owned by caller',
  })
  async setTelegramTarget(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: SetTelegramTargetRequestDto,
  ): Promise<void> {
    await this.telegramBinding.setTarget(
      requireAuthUser(req).id,
      id,
      dto.telegramBotId,
    );
  }
}
