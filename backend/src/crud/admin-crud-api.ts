import { UseGuards, applyDecorators } from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiHeader,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { X_API_KEY } from '../constants/api-key.constants.js';
import { AdminGuard } from '../guards/admin.guard.js';
import { ApiKeyGuard } from '../guards/api-key.guard.js';
import { ApiErrorDto } from './dto/error.dto.js';

/**
 * Guard envelope of the admin CRUD controllers (design D3): the
 * ApiKeyGuard + AdminGuard pair, the x-api-key header documentation and the
 * shared 401/403 responses. Every admin CRUD controller used to repeat
 * these decorators verbatim; the strings are part of the OpenAPI contract,
 * so the defaults below are pinned to the historical values and overrides
 * exist only for controllers with their own wording.
 */
export function AdminCrudApi(
  options: {
    headerDescription?: string;
    unauthorizedDescription?: string;
  } = {},
) {
  const {
    headerDescription = 'API key of an ADMIN account (?apiKey= also works).',
    unauthorizedDescription = 'No valid API key',
  } = options;
  return applyDecorators(
    UseGuards(ApiKeyGuard, AdminGuard),
    ApiHeader({
      name: X_API_KEY,
      required: false,
      description: headerDescription,
    }),
    ApiUnauthorizedResponse({
      type: ApiErrorDto,
      description: unauthorizedDescription,
    }),
    ApiForbiddenResponse({
      type: ApiErrorDto,
      description: 'Authenticated account is not an admin',
    }),
  );
}
