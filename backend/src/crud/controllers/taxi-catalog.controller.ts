import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AdminCrudApi } from '../admin-crud-api.js';
import { ApiErrorDto } from '../dto/error.dto.js';
import {
  CreateTaxiCarRequestDto,
  CreateTaxiCityRequestDto,
  CreateTaxiDepartureSlotRequestDto,
  CreateTaxiDriverRequestDto,
  CreateTaxiExtraServiceRequestDto,
  CreateTaxiPassengerOptionRequestDto,
  TaxiCarDto,
  TaxiCarListDto,
  TaxiCityDto,
  TaxiCityListDto,
  TaxiDepartureSlotDto,
  TaxiDepartureSlotListDto,
  TaxiDriverDto,
  TaxiDriverListDto,
  TaxiExtraServiceDto,
  TaxiExtraServiceListDto,
  TaxiPassengerOptionDto,
  TaxiPassengerOptionListDto,
  UpdateTaxiCarRequestDto,
  UpdateTaxiCityRequestDto,
  UpdateTaxiDepartureSlotRequestDto,
  UpdateTaxiDriverRequestDto,
  UpdateTaxiExtraServiceRequestDto,
  UpdateTaxiPassengerOptionRequestDto,
} from '../dto/taxi-catalog.dto.js';
import { TaxiCarsService } from '../services/taxi-cars.service.js';
import { TaxiCitiesService } from '../services/taxi-cities.service.js';
import { TaxiDepartureSlotsService } from '../services/taxi-departure-slots.service.js';
import { TaxiDriversService } from '../services/taxi-drivers.service.js';
import { TaxiExtraServicesService } from '../services/taxi-extra-services.service.js';
import { TaxiPassengerOptionsService } from '../services/taxi-passenger-options.service.js';

/**
 * Admin CRUD over the taxi dictionaries. Every sub-resource requires the
 * admin guard envelope (AdminCrudApi); value validation happens in the
 * per-resource services on the generic CrudService stack (design D2/D3).
 */
@ApiTags('taxi')
@Controller('taxi')
@AdminCrudApi()
export class TaxiCatalogController {
  constructor(
    private readonly cities: TaxiCitiesService,
    private readonly extraServices: TaxiExtraServicesService,
    private readonly slots: TaxiDepartureSlotsService,
    private readonly passengerOptions: TaxiPassengerOptionsService,
    private readonly drivers: TaxiDriversService,
    private readonly cars: TaxiCarsService,
  ) {}

  /* --------------------------------- cities --------------------------------- */

  @Get('cities')
  @ApiOperation({ summary: 'List cities ordered by km marker' })
  @ApiOkResponse({ type: TaxiCityListDto })
  listCities(): Promise<TaxiCityListDto> {
    return this.cities.list();
  }

  @Post('cities')
  @ApiOperation({ summary: 'Create a city' })
  @ApiCreatedResponse({ type: TaxiCityDto })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'Empty name or negative/non-integer distanceKm',
  })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: 'City name already exists',
  })
  createCity(@Body() dto: CreateTaxiCityRequestDto) {
    return this.cities.create(dto);
  }

  @Patch('cities/:id')
  @ApiOperation({ summary: 'Update a city' })
  @ApiParam({ name: 'id', description: 'City id' })
  @ApiOkResponse({ type: TaxiCityDto })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'Invalid field values',
  })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: 'City name already exists',
  })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: 'City not found' })
  updateCity(@Param('id') id: string, @Body() dto: UpdateTaxiCityRequestDto) {
    return this.cities.update(id, dto);
  }

  @Delete('cities/:id')
  @ApiOperation({
    summary:
      'Delete a city (price pairs cascade; wizard drafts referencing it reset)',
  })
  @ApiParam({ name: 'id', description: 'City id' })
  @ApiNoContentResponse({ description: 'City deleted' })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'City is referenced by submitted taxi orders',
  })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: 'City not found' })
  @HttpCode(204)
  async removeCity(@Param('id') id: string): Promise<void> {
    await this.cities.remove(id);
  }

  /* -------------------------------- services -------------------------------- */

  @Get('services')
  @ApiOperation({ summary: 'List extra services ordered for the wizard step' })
  @ApiOkResponse({ type: TaxiExtraServiceListDto })
  listServices(): Promise<TaxiExtraServiceListDto> {
    return this.extraServices.list();
  }

  @Post('services')
  @ApiOperation({ summary: 'Create an extra service' })
  @ApiCreatedResponse({ type: TaxiExtraServiceDto })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'Empty name or negative/non-integer surcharge',
  })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: 'Service name already exists',
  })
  createService(@Body() dto: CreateTaxiExtraServiceRequestDto) {
    return this.extraServices.create(dto);
  }

  @Patch('services/:id')
  @ApiOperation({ summary: 'Update an extra service' })
  @ApiParam({ name: 'id', description: 'Service id' })
  @ApiOkResponse({ type: TaxiExtraServiceDto })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'Invalid field values',
  })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: 'Service name already exists',
  })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: 'Service not found' })
  updateService(
    @Param('id') id: string,
    @Body() dto: UpdateTaxiExtraServiceRequestDto,
  ) {
    return this.extraServices.update(id, dto);
  }

  @Delete('services/:id')
  @ApiOperation({ summary: 'Delete an extra service' })
  @ApiParam({ name: 'id', description: 'Service id' })
  @ApiNoContentResponse({ description: 'Service deleted' })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: 'Service not found' })
  @HttpCode(204)
  async removeService(@Param('id') id: string): Promise<void> {
    await this.extraServices.remove(id);
  }

  /* ----------------------------- departure slots ----------------------------- */

  @Get('departure-slots')
  @ApiOperation({ summary: 'List departure slots ordered for the wizard step' })
  @ApiOkResponse({ type: TaxiDepartureSlotListDto })
  listDepartureSlots(): Promise<TaxiDepartureSlotListDto> {
    return this.slots.list();
  }

  @Post('departure-slots')
  @ApiOperation({ summary: 'Create a departure slot' })
  @ApiCreatedResponse({ type: TaxiDepartureSlotDto })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'time must be HH:MM (00:00..23:59)',
  })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: 'Departure time already exists',
  })
  createDepartureSlot(@Body() dto: CreateTaxiDepartureSlotRequestDto) {
    return this.slots.create(dto);
  }

  @Patch('departure-slots/:id')
  @ApiOperation({ summary: 'Update a departure slot' })
  @ApiParam({ name: 'id', description: 'Slot id' })
  @ApiOkResponse({ type: TaxiDepartureSlotDto })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'Invalid time format',
  })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: 'Departure time already exists',
  })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: 'Slot not found' })
  updateDepartureSlot(
    @Param('id') id: string,
    @Body() dto: UpdateTaxiDepartureSlotRequestDto,
  ) {
    return this.slots.update(id, dto);
  }

  @Delete('departure-slots/:id')
  @ApiOperation({ summary: 'Delete a departure slot' })
  @ApiParam({ name: 'id', description: 'Slot id' })
  @ApiNoContentResponse({ description: 'Slot deleted' })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: 'Slot not found' })
  @HttpCode(204)
  async removeDepartureSlot(@Param('id') id: string): Promise<void> {
    await this.slots.remove(id);
  }

  /* ---------------------------- passenger options ---------------------------- */

  @Get('passenger-options')
  @ApiOperation({ summary: 'List passenger-count options' })
  @ApiOkResponse({ type: TaxiPassengerOptionListDto })
  listPassengerOptions(): Promise<TaxiPassengerOptionListDto> {
    return this.passengerOptions.list();
  }

  @Post('passenger-options')
  @ApiOperation({ summary: 'Create a passenger-count option' })
  @ApiCreatedResponse({ type: TaxiPassengerOptionDto })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'count must be a positive integer',
  })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: 'Passenger option already exists',
  })
  createPassengerOption(@Body() dto: CreateTaxiPassengerOptionRequestDto) {
    return this.passengerOptions.create(dto);
  }

  @Patch('passenger-options/:id')
  @ApiOperation({ summary: 'Update a passenger-count option' })
  @ApiParam({ name: 'id', description: 'Option id' })
  @ApiOkResponse({ type: TaxiPassengerOptionDto })
  @ApiBadRequestResponse({ type: ApiErrorDto, description: 'Invalid count' })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: 'Passenger option already exists',
  })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: 'Option not found' })
  updatePassengerOption(
    @Param('id') id: string,
    @Body() dto: UpdateTaxiPassengerOptionRequestDto,
  ) {
    return this.passengerOptions.update(id, dto);
  }

  @Delete('passenger-options/:id')
  @ApiOperation({ summary: 'Delete a passenger-count option' })
  @ApiParam({ name: 'id', description: 'Option id' })
  @ApiNoContentResponse({ description: 'Option deleted' })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: 'Option not found' })
  @HttpCode(204)
  async removePassengerOption(@Param('id') id: string): Promise<void> {
    await this.passengerOptions.remove(id);
  }

  /* -------------------------- drivers and their cars ------------------------- */

  @Get('drivers')
  @ApiOperation({ summary: 'List drivers with their nested cars' })
  @ApiOkResponse({ type: TaxiDriverListDto })
  listDrivers(): Promise<TaxiDriverListDto> {
    return this.drivers.list();
  }

  @Post('drivers')
  @ApiOperation({ summary: 'Create a driver' })
  @ApiCreatedResponse({ type: TaxiDriverDto })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'Empty fullName or phone',
  })
  createDriver(@Body() dto: CreateTaxiDriverRequestDto) {
    return this.drivers.create(dto);
  }

  @Patch('drivers/:id')
  @ApiOperation({ summary: 'Update a driver' })
  @ApiParam({ name: 'id', description: 'Driver id' })
  @ApiOkResponse({ type: TaxiDriverDto })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'Invalid field values',
  })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: 'Driver not found' })
  updateDriver(
    @Param('id') id: string,
    @Body() dto: UpdateTaxiDriverRequestDto,
  ) {
    return this.drivers.update(id, dto);
  }

  @Delete('drivers/:id')
  @ApiOperation({
    summary:
      'Delete a driver together with his cars; blocked while any car is busy',
  })
  @ApiParam({ name: 'id', description: 'Driver id' })
  @ApiNoContentResponse({ description: 'Driver and his cars deleted' })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'A car of this driver is busy with an active order',
  })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: 'Driver not found' })
  @HttpCode(204)
  async removeDriver(@Param('id') id: string): Promise<void> {
    await this.drivers.remove(id);
  }

  @Get('drivers/:driverId/cars')
  @ApiOperation({ summary: 'List cars of one driver' })
  @ApiParam({ name: 'driverId', description: 'Driver id' })
  @ApiOkResponse({ type: TaxiCarListDto })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: 'Driver not found' })
  listCars(@Param('driverId') driverId: string): Promise<TaxiCarListDto> {
    return this.cars.list(driverId);
  }

  @Post('drivers/:driverId/cars')
  @ApiOperation({ summary: 'Add a car to a driver' })
  @ApiParam({ name: 'driverId', description: 'Driver id' })
  @ApiCreatedResponse({ type: TaxiCarDto })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'Non-positive seats, non-feature service or invalid fields',
  })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: 'License plate already exists',
  })
  @ApiNotFoundResponse({
    type: ApiErrorDto,
    description: 'Driver or car-feature service not found',
  })
  createCar(
    @Param('driverId') driverId: string,
    @Body() dto: CreateTaxiCarRequestDto,
  ) {
    return this.cars.create(driverId, dto);
  }

  @Patch('drivers/:driverId/cars/:carId')
  @ApiOperation({
    summary: 'Update a car (featureServiceIds replaces the whole feature list)',
  })
  @ApiParam({ name: 'driverId', description: 'Driver id' })
  @ApiParam({ name: 'carId', description: 'Car id' })
  @ApiOkResponse({ type: TaxiCarDto })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'Non-positive seats, non-feature service or invalid fields',
  })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: 'License plate already exists',
  })
  @ApiNotFoundResponse({
    type: ApiErrorDto,
    description: 'Driver, car or car-feature service not found',
  })
  updateCar(
    @Param('driverId') driverId: string,
    @Param('carId') carId: string,
    @Body() dto: UpdateTaxiCarRequestDto,
  ) {
    return this.cars.update(driverId, carId, dto);
  }

  @Delete('drivers/:driverId/cars/:carId')
  @ApiOperation({ summary: 'Delete a car; blocked while it is busy' })
  @ApiParam({ name: 'driverId', description: 'Driver id' })
  @ApiParam({ name: 'carId', description: 'Car id' })
  @ApiNoContentResponse({ description: 'Car deleted' })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: 'Car is busy with an active taxi order',
  })
  @ApiNotFoundResponse({
    type: ApiErrorDto,
    description: 'Driver or car not found',
  })
  @HttpCode(204)
  async removeCar(
    @Param('driverId') driverId: string,
    @Param('carId') carId: string,
  ): Promise<void> {
    await this.cars.remove(driverId, carId);
  }
}
