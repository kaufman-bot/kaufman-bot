import { Injectable } from '@nestjs/common';
import {
  AutoCalcRequestDto,
  AutoCalcResultDto,
} from '../../crud/dto/taxi-price-matrix.dto.js';
import {
  normalizePair,
  requirePrice,
} from '../../crud/services/taxi-price-matrix.service.js';
import { ValidationError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { PrismaService } from '../../prisma/prisma.service.js';

/**
 * Domain use-case over the taxi price matrix (design D5): recalculates every
 * pair from the price between the extreme cities (min/max `distanceKm` among
 * ACTIVE cities): pricePerKm = price / totalKm, pair price =
 * round(|Δkm| × pricePerKm). The extreme pair receives the entered price
 * exactly; existing prices are overwritten, not summed (D5). Plain price
 * reads/writes stay in the crud zone — domain may depend on crud, never the
 * reverse.
 */
@Injectable()
export class TaxiPricingService {
  constructor(private readonly prisma: PrismaService) {}

  async autoCalc(dto: AutoCalcRequestDto): Promise<AutoCalcResultDto> {
    const price = requirePrice(dto.price);
    const cities = await this.prisma.taxiCity.findMany({
      where: { isActive: true },
      orderBy: [{ distanceKm: 'asc' }],
    });
    if (cities.length < 2) {
      throw new ValidationError(
        ERROR_CODES.TAXI_AUTO_CALC_CITIES,
        ERROR_MESSAGES.TAXI_AUTO_CALC_CITIES,
      );
    }
    const totalKm = cities[cities.length - 1].distanceKm - cities[0].distanceKm;
    if (totalKm === 0) {
      throw new ValidationError(
        ERROR_CODES.TAXI_AUTO_CALC_EXTREME,
        ERROR_MESSAGES.TAXI_AUTO_CALC_EXTREME,
      );
    }
    const pricePerKm = price / totalKm;
    const ops = [];
    for (let i = 0; i < cities.length; i++) {
      for (let j = i + 1; j < cities.length; j++) {
        const [fromCityId, toCityId] = normalizePair(
          cities[i].id,
          cities[j].id,
        );
        const pairPrice = Math.round(
          Math.abs(cities[j].distanceKm - cities[i].distanceKm) * pricePerKm,
        );
        ops.push(
          this.prisma.taxiCityPrice.upsert({
            where: { fromCityId_toCityId: { fromCityId, toCityId } },
            update: { price: pairPrice },
            create: { fromCityId, toCityId, price: pairPrice },
          }),
        );
      }
    }
    await this.prisma.$transaction(ops);
    return { pairs: ops.length };
  }
}
