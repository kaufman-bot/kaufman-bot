import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { X_API_KEY } from '../../constants/api-key.constants.js';
import { ApiErrorDto } from '../../crud/dto/error.dto.js';
import {
  AutoCalcRequestDto,
  AutoCalcResultDto,
} from '../../crud/dto/taxi-price-matrix.dto.js';
import { AdminGuard } from '../../guards/admin.guard.js';
import { ApiKeyGuard } from '../../guards/api-key.guard.js';
import { TaxiPricingService } from '../services/taxi-pricing.service.js';

/**
 * Domain endpoint of the taxi price matrix (design D5): the proportional
 * auto-calculation is business logic, so its route lives in the domain zone,
 * while the plain matrix CRUD (GET matrix, PUT pair price) stays in
 * crud/controllers/taxi-price-matrix.controller. Same route prefix and the
 * same guard envelope as the crud sibling — the public API is unchanged.
 */
@ApiTags('taxi')
@Controller('taxi/price-matrix')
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
export class TaxiPricingController {
  constructor(private readonly pricing: TaxiPricingService) {}

  @Post('auto-calc')
  @ApiOperation({
    summary: 'Recalculate every pair from the extreme-cities price',
    // Pinned: the operation moved from the crud controller to this domain
    // one, but the generated SDK and e2e call sites keep the original id
    // (design D6: the openapi contract stays 1:1).
    operationId: 'TaxiPriceMatrixController_autoCalc_v1',
  })
  @ApiOkResponse({ type: AutoCalcResultDto })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'Invalid price or fewer than two active cities',
  })
  autoCalc(@Body() dto: AutoCalcRequestDto): Promise<AutoCalcResultDto> {
    return this.pricing.autoCalc(dto);
  }
}
