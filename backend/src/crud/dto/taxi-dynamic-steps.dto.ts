import { ApiProperty } from '@nestjs/swagger';

/**
 * DTOs of the taxi dynamic wizard steps (change add-taxi-dynamic-steps).
 * Only field *shapes* live here — all value rules (non-empty title, allowed
 * `carAttribute` values, positive `value` on system PAX options) are enforced
 * in the per-resource CrudService descendants in `../services/`, mirroring
 * the controller-dto-swagger / service-layer-split conventions.
 */

/* --------------------------------- options --------------------------------- */

/**
 * Variant of a dynamic step: `label` is the button caption in the bot;
 * `value` carries the machine meaning for the system PAX step (passenger
 * count used by car assignment) and stays null for regular steps.
 */
export class TaxiDynamicOptionDto {
  @ApiProperty({ description: 'Button caption in the bot', example: 'чёрный' })
  label: string;

  @ApiProperty({
    description:
      'Machine value of the system PAX step option (passenger count); null for regular steps',
    required: false,
    nullable: true,
    type: Number,
  })
  value?: number | null;

  @ApiProperty({
    description: 'Inactive options are hidden from the wizard',
    default: true,
  })
  isActive: boolean;

  @ApiProperty({
    description: 'Manual order within the wizard step',
    example: 0,
  })
  sortOrder: number;

  @ApiProperty({ description: 'Id of the owning step' })
  stepId: string;

  @ApiProperty({ description: 'cuid of the option', example: 'clx…' })
  id: string;

  constructor(partial: Partial<TaxiDynamicOptionDto> = {}) {
    Object.assign(this, partial);
  }
}

export class TaxiDynamicOptionListDto {
  @ApiProperty({ type: TaxiDynamicOptionDto, isArray: true })
  options: TaxiDynamicOptionDto[];

  constructor(partial: Partial<TaxiDynamicOptionListDto> = {}) {
    Object.assign(this, partial);
  }
}

/** Body of `POST /taxi/dynamic-steps/:id/options`. */
export class CreateTaxiDynamicOptionRequestDto {
  @ApiProperty({
    description: 'Button caption in the bot',
    example: 'серебристый',
  })
  label: string;

  @ApiProperty({
    description:
      'Machine value of the system PAX step option (passenger count, positive integer); ignored for regular steps',
    required: false,
    nullable: true,
    type: Number,
  })
  value?: number | null;

  @ApiProperty({ required: false, default: true })
  isActive?: boolean;

  @ApiProperty({ required: false, default: 0 })
  sortOrder?: number;

  constructor(partial: Partial<CreateTaxiDynamicOptionRequestDto> = {}) {
    Object.assign(this, partial);
  }
}

/** Body of `PATCH /taxi/dynamic-options/:id`. Omitted fields stay unchanged. */
export class UpdateTaxiDynamicOptionRequestDto {
  @ApiProperty({ description: 'Button caption in the bot', required: false })
  label?: string;

  @ApiProperty({
    description:
      'Machine value of the system PAX step option (positive integer); ignored for regular steps',
    required: false,
    nullable: true,
    type: Number,
  })
  value?: number | null;

  @ApiProperty({ required: false })
  isActive?: boolean;

  @ApiProperty({ required: false })
  sortOrder?: number;

  constructor(partial: Partial<UpdateTaxiDynamicOptionRequestDto> = {}) {
    Object.assign(this, partial);
  }
}

/* ---------------------------------- steps ---------------------------------- */

/**
 * Dynamic wizard step managed by the admin. Former dictionaries «Время
 * выезда» and «Количество человек» are system steps of the same mechanism
 * (`systemKey` marks them: protected from deletion, machine value on their
 * options). `carAttribute: color` makes car assignment filter free cars by
 * the chosen option label.
 */
export class TaxiDynamicStepDto {
  @ApiProperty({
    description:
      'Step title — also the bot prompt of the step and the summary line of the order',
    example: 'Выбор цвета машины',
  })
  title: string;

  @ApiProperty({
    description:
      'Car attribute the choice filters the auto-assignment by; the only allowed value is `color`',
    required: false,
    nullable: true,
    enum: ['color'],
  })
  carAttribute?: 'color' | null;

  @ApiProperty({
    description:
      'Marks a system step (SLOT — departure time, PAX — passenger count): protected from deletion',
    required: false,
    nullable: true,
    enum: ['SLOT', 'PAX'],
  })
  systemKey?: string | null;

  @ApiProperty({
    description: 'Inactive steps are skipped by the wizard',
    default: true,
  })
  isActive: boolean;

  @ApiProperty({
    description:
      'Position in the wizard sequence between the destination city and the extra services',
    example: 30,
  })
  sortOrder: number;

  @ApiProperty({
    description: 'Options of the step, ordered for the wizard buttons',
    type: TaxiDynamicOptionDto,
    isArray: true,
  })
  options: TaxiDynamicOptionDto[];

  @ApiProperty({ description: 'cuid of the step', example: 'clx…' })
  id: string;

  constructor(partial: Partial<TaxiDynamicStepDto> = {}) {
    Object.assign(this, partial);
  }
}

export class TaxiDynamicStepListDto {
  @ApiProperty({ type: TaxiDynamicStepDto, isArray: true })
  steps: TaxiDynamicStepDto[];

  constructor(partial: Partial<TaxiDynamicStepListDto> = {}) {
    Object.assign(this, partial);
  }
}

/** Body of `POST /taxi/dynamic-steps`. */
export class CreateTaxiDynamicStepRequestDto {
  @ApiProperty({
    description: 'Step title (non-empty) — bot prompt and summary line',
    example: 'Выбор цвета машины',
  })
  title: string;

  @ApiProperty({
    description: 'Car attribute the choice filters by; null means no binding',
    required: false,
    nullable: true,
    enum: ['color'],
  })
  carAttribute?: 'color' | null;

  @ApiProperty({ required: false, default: true })
  isActive?: boolean;

  @ApiProperty({ required: false, default: 0 })
  sortOrder?: number;

  constructor(partial: Partial<CreateTaxiDynamicStepRequestDto> = {}) {
    Object.assign(this, partial);
  }
}

/** Body of `PATCH /taxi/dynamic-steps/:id`. Omitted fields stay unchanged. */
export class UpdateTaxiDynamicStepRequestDto {
  @ApiProperty({ description: 'Step title (non-empty)', required: false })
  title?: string;

  @ApiProperty({
    description:
      'Car attribute the choice filters by; explicit null clears the binding',
    required: false,
    nullable: true,
    enum: ['color'],
  })
  carAttribute?: 'color' | null;

  @ApiProperty({ required: false })
  isActive?: boolean;

  @ApiProperty({ required: false })
  sortOrder?: number;

  constructor(partial: Partial<UpdateTaxiDynamicStepRequestDto> = {}) {
    Object.assign(this, partial);
  }
}
