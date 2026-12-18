import { Injectable } from '@nestjs/common';
import { NotFoundError, ValidationError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { parseOrThrow } from '../../errors/zod-parse.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { nonNegativeIntSchema } from '../../schemas/non-negative-int.schema.js';
import {
  SetPairPriceRequestDto,
  TaxiPriceMatrixDto,
} from '../dto/taxi-price-matrix.dto.js';

/** Shared validation: a pair price is a non-negative integer ruble amount. */
export function requirePrice(value: unknown): number {
  return parseOrThrow(
    nonNegativeIntSchema('price'),
    value,
    ERROR_CODES.TAXI_PRICE_NON_NEGATIVE,
  );
}

/**
 * Shared normalization: prices live once per unordered pair, addressed as
 * `fromCityId < toCityId` (lexicographic) — symmetry needs no second row and
 * no extra query. Exported for the domain pricing use-case (design D5).
 */
export function normalizePair(a: string, b: string): [string, string] {
  if (a === b) {
    throw new ValidationError(
      ERROR_CODES.TAXI_PRICE_CITIES_SAME,
      ERROR_MESSAGES.TAXI_PRICE_CITIES_SAME,
    );
  }
  return a < b ? [a, b] : [b, a];
}

/**
 * Entity-CRUD over the taxi price matrix (design D5): plain reads/writes of
 * pair prices. The proportional auto-calculation is a domain use-case
 * (domain/services/taxi-pricing.service) reached through its own domain
 * controller on the same route prefix — the crud zone does not depend on the
 * domain one.
 */
@Injectable()
export class TaxiPriceMatrixService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Builds the admin matrix view: cities ordered by km marker plus every
   * stored pair price (one row per unordered pair).
   */
  async getMatrix(): Promise<TaxiPriceMatrixDto> {
    const [cities, prices] = await Promise.all([
      this.prisma.taxiCity.findMany({ orderBy: [{ distanceKm: 'asc' }] }),
      this.prisma.taxiCityPrice.findMany({
        orderBy: [{ fromCityId: 'asc' }, { toCityId: 'asc' }],
      }),
    ]);
    return {
      cities: cities.map(({ id, name, distanceKm }) => ({
        id,
        name,
        distanceKm,
      })),
      prices: prices.map(({ fromCityId, toCityId, price }) => ({
        fromCityId,
        toCityId,
        price,
      })),
    };
  }

  /**
   * Creates or overwrites the price of one pair. Both directions of the
   * request address the same normalized row — symmetry for free (D6).
   */
  async setPairPrice(
    fromCityId: string,
    toCityId: string,
    dto: SetPairPriceRequestDto,
  ): Promise<{ fromCityId: string; toCityId: string; price: number }> {
    const price = requirePrice(dto.price);
    const [a, b] = normalizePair(fromCityId, toCityId);
    await this.requireCitiesExist(a, b);
    await this.prisma.taxiCityPrice.upsert({
      where: { fromCityId_toCityId: { fromCityId: a, toCityId: b } },
      update: { price },
      create: { fromCityId: a, toCityId: b, price },
    });
    return { fromCityId: a, toCityId: b, price };
  }

  /**
   * Wizard helper: reads the normalized pair price or `null` when unset.
   */
  async pairPrice(
    fromCityId: string,
    toCityId: string,
  ): Promise<number | null> {
    const [a, b] = normalizePair(fromCityId, toCityId);
    const row = await this.prisma.taxiCityPrice.findUnique({
      where: { fromCityId_toCityId: { fromCityId: a, toCityId: b } },
    });
    return row ? row.price : null;
  }

  private async requireCitiesExist(a: string, b: string) {
    const cities = await this.prisma.taxiCity.findMany({
      where: { id: { in: [a, b] } },
    });
    if (cities.length !== 2) {
      throw new NotFoundError(
        ERROR_CODES.TAXI_CITY_NOT_FOUND,
        ERROR_MESSAGES.TAXI_CITY_NOT_FOUND,
      );
    }
  }
}
