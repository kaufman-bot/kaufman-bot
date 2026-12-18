import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AdminCrudApi } from '../admin-crud-api.js';
import { ApiErrorDto } from '../dto/error.dto.js';
import {
  SetPairPriceRequestDto,
  TaxiPriceMatrixDto,
  TaxiPricePairDto,
} from '../dto/taxi-price-matrix.dto.js';
import { TaxiPriceMatrixService } from '../services/taxi-price-matrix.service.js';

/**
 * Admin CRUD endpoints of the taxi price matrix: read the whole matrix and
 * set one symmetric pair price. The auto-calculation is a domain use-case —
 * its endpoint lives in domain/controllers/taxi-pricing.controller on the
 * same route prefix (design D5/D6).
 */
@ApiTags('taxi')
@Controller('taxi/price-matrix')
@AdminCrudApi()
export class TaxiPriceMatrixController {
  constructor(private readonly matrix: TaxiPriceMatrixService) {}

  @Get()
  @ApiOperation({ summary: 'Cities (by km marker) plus all pair prices' })
  @ApiOkResponse({ type: TaxiPriceMatrixDto })
  getMatrix(): Promise<TaxiPriceMatrixDto> {
    return this.matrix.getMatrix();
  }

  @Put(':fromCityId/:toCityId')
  @ApiOperation({
    summary: 'Create or overwrite the price of one unordered pair',
  })
  @ApiParam({ name: 'fromCityId', description: 'First city id' })
  @ApiParam({ name: 'toCityId', description: 'Second city id' })
  @ApiOkResponse({ type: TaxiPricePairDto })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'Negative/fractional price or identical city ids',
  })
  @ApiNotFoundResponse({
    type: ApiErrorDto,
    description: 'One of the cities does not exist',
  })
  setPairPrice(
    @Param('fromCityId') fromCityId: string,
    @Param('toCityId') toCityId: string,
    @Body() dto: SetPairPriceRequestDto,
  ): Promise<TaxiPricePairDto> {
    return this.matrix.setPairPrice(fromCityId, toCityId, dto);
  }
}
