import { Injectable } from '@nestjs/common';
import { NotFoundError, ValidationError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { parseOrThrow } from '../../errors/zod-parse.js';
import { TaxiOrderStatus } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { taxiOrderStatusSchema } from '../../schemas/taxi-order.schema.js';
import {
  TaxiOrderCarSnapshotDto,
  TaxiOrderDto,
  TaxiOrderDynamicChoiceDto,
  TaxiOrderListDto,
  TaxiOrderServiceSnapshotDto,
  UpdateTaxiOrderStatusRequestDto,
} from '../dto/taxi-orders.dto.js';

/**
 * Admin view over submitted taxi orders (design D2). Wizard drafts (status
 * DRAFT) are internal and never listed; the default filter shows only the
 * active statuses NEW + CONFIRMED. Display fields come from the order's
 * immutable snapshots, so later dictionary edits cannot change past orders.
 */
@Injectable()
export class TaxiOrdersService {
  /** Default listing: current work only (spec «Дефолтный фильтр»). */
  private static readonly DEFAULT_STATUSES: TaxiOrderStatus[] = [
    'NEW',
    'CONFIRMED',
  ];

  constructor(private readonly prisma: PrismaService) {}

  async list(status?: string): Promise<TaxiOrderListDto> {
    const statuses =
      status === undefined
        ? TaxiOrdersService.DEFAULT_STATUSES
        : [
            parseOrThrow(
              taxiOrderStatusSchema,
              status,
              ERROR_CODES.TAXI_ORDER_STATUS_INVALID,
            ),
          ];
    const orders = await this.prisma.taxiOrder.findMany({
      where: { status: { in: statuses } },
      orderBy: [{ createdAt: 'desc' }],
      include: { user: true },
    });
    return { orders: orders.map((order) => this.toDto(order)) };
  }

  async updateStatus(
    id: string,
    dto: UpdateTaxiOrderStatusRequestDto,
  ): Promise<TaxiOrderDto> {
    const next = parseOrThrow(
      taxiOrderStatusSchema,
      dto.status,
      ERROR_CODES.TAXI_ORDER_STATUS_INVALID,
    );
    const existing = await this.prisma.taxiOrder.findUnique({
      where: { id },
      include: { user: true },
    });
    if (!existing) {
      throw new NotFoundError(
        ERROR_CODES.TAXI_ORDER_NOT_FOUND,
        ERROR_MESSAGES.TAXI_ORDER_NOT_FOUND,
      );
    }
    if (existing.status === 'DRAFT') {
      throw new ValidationError(
        ERROR_CODES.TAXI_WIZARD_FORBIDDEN,
        ERROR_MESSAGES.TAXI_WIZARD_FORBIDDEN,
      );
    }
    const order = await this.prisma.taxiOrder.update({
      where: { id },
      data: { status: next },
      include: { user: true },
    });
    return this.toDto(order);
  }

  private toDto(order: {
    id: string;
    status: TaxiOrderStatus;
    passengerCount: number | null;
    fromCityName: string | null;
    toCityName: string | null;
    departureSlotLabel: string | null;
    dynamicChoices: unknown;
    serviceSnapshot: unknown;
    carSnapshot: unknown;
    priceBase: number | null;
    priceTotal: number | null;
    createdAt: Date;
    confirmedAt: Date | null;
    user: { id: string; email: string };
  }): TaxiOrderDto {
    const services = Array.isArray(order.serviceSnapshot)
      ? (order.serviceSnapshot as TaxiOrderServiceSnapshotDto[])
      : [];
    const dynamicChoices = Array.isArray(order.dynamicChoices)
      ? (order.dynamicChoices as TaxiOrderDynamicChoiceDto[])
      : [];
    const car =
      order.carSnapshot && typeof order.carSnapshot === 'object'
        ? (order.carSnapshot as TaxiOrderCarSnapshotDto)
        : null;
    return new TaxiOrderDto({
      id: order.id,
      status: order.status,
      passengerId: order.user.id,
      passengerEmail: order.user.email,
      fromCityName: order.fromCityName,
      toCityName: order.toCityName,
      departureSlotLabel: order.departureSlotLabel,
      passengerCount: order.passengerCount,
      dynamicChoices,
      services,
      priceBase: order.priceBase,
      priceTotal: order.priceTotal,
      carSnapshot: car,
      createdAt: order.createdAt.toISOString(),
      confirmedAt: order.confirmedAt ? order.confirmedAt.toISOString() : null,
    });
  }
}
