import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { createObserveModule } from '@nestjs/observe';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'path';
import { AdminUsersController } from './crud/controllers/admin-users.controller.js';
import { ApiKeysController } from './crud/controllers/api-keys.controller.js';
import { ButtonPresetsController } from './crud/controllers/button-presets.controller.js';
import { TaxiCatalogController } from './crud/controllers/taxi-catalog.controller.js';
import { TaxiPriceMatrixController } from './crud/controllers/taxi-price-matrix.controller.js';
import { TelegramBotsController } from './crud/controllers/telegram-bots.controller.js';
import { ApiKeysService } from './crud/services/api-keys.service.js';
import { ButtonPresetsService } from './crud/services/button-presets.service.js';
import { TaxiCarsService } from './crud/services/taxi-cars.service.js';
import { TaxiCitiesService } from './crud/services/taxi-cities.service.js';
import { TaxiDriversService } from './crud/services/taxi-drivers.service.js';
import { TaxiDynamicOptionsService } from './crud/services/taxi-dynamic-options.service.js';
import { TaxiDynamicStepsService } from './crud/services/taxi-dynamic-steps.service.js';
import { TaxiExtraServicesService } from './crud/services/taxi-extra-services.service.js';
import { TaxiPriceMatrixService } from './crud/services/taxi-price-matrix.service.js';
import { TelegramBotsService } from './crud/services/telegram-bots.service.js';
import { UsersService } from './crud/services/users.service.js';
import { AdminUserTargetController } from './domain/controllers/admin-user-target.controller.js';
import { AuthController } from './domain/controllers/auth.controller.js';
import { ChatController } from './domain/controllers/chat.controller.js';
import { HealthController } from './domain/controllers/health.controller.js';
import { MockBotController } from './domain/controllers/mock-bot.controller.js';
import { TaxiOrdersController } from './domain/controllers/taxi-orders.controller.js';
import { TaxiPricingController } from './domain/controllers/taxi-pricing.controller.js';
import { TelegramLaunchController } from './domain/controllers/telegram-launch.controller.js';
import { TelegramLoginController } from './domain/controllers/telegram-login.controller.js';
import { TelegramWebhookController } from './domain/controllers/telegram-webhook.controller.js';
import { TimeController } from './domain/controllers/time.controller.js';
import { TelegramAuthPlugin } from './domain/plugins/auth/telegram-auth.plugin.js';
import { BOT_PLUGINS } from './domain/plugins/bot-plugin.interface.js';
import { BotPluginsService } from './domain/plugins/bot-plugins.service.js';
import { PingPongPlugin } from './domain/plugins/ping-pong/ping-pong.plugin.js';
import { SettingsPlugin } from './domain/plugins/settings/settings.plugin.js';
import { TaxiCarAssignmentService } from './domain/plugins/taxi/taxi-car-assignment.service.js';
import { TaxiPlugin } from './domain/plugins/taxi/taxi.plugin.js';
import { TELEGRAM_BOT_UPDATE_HANDLERS } from './domain/plugins/telegram-bot-handler.interface.js';
import { TimePlugin } from './domain/plugins/time/time.plugin.js';
import { AuthService } from './domain/services/auth.service.js';
import { ChatEventsService } from './domain/services/chat-events.service.js';
import { ChatService } from './domain/services/chat.service.js';
import { DevTunnelService } from './domain/services/dev-tunnel.service.js';
import { MessageChannelService } from './domain/services/message-channel.service.js';
import { MockBotService } from './domain/services/mock-bot.service.js';
import { TaxiOrdersService } from './domain/services/taxi-orders.service.js';
import { TaxiPricingService } from './domain/services/taxi-pricing.service.js';
import { TelegramBindingService } from './domain/services/telegram-binding.service.js';
import { TelegramBridgeService } from './domain/services/telegram-bridge.service.js';
import { TelegramLoginService } from './domain/services/telegram-login.service.js';
import { TelegramPollingService } from './domain/services/telegram-polling.service.js';
import { TelegramSenderRegistry } from './domain/services/telegram-sender-registry.service.js';
import { TelegramWebhookService } from './domain/services/telegram-webhook.service.js';
import { HttpExceptionFilter } from './errors/http-exception.filter.js';
import { BOT_WEBHOOK_SYNC_PORT } from './interfaces/bot-webhook-port.interface.js';
import { PrismaModule } from './prisma/index.js';
import { SeedModule } from './seed/seed.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

// ServeStaticModule подключается только в prod-режиме (NODE_ENV=production),
// чтобы в dev (start:dev) бэкенд не раздавал статику — фронтенд живёт на
// отдельном dev-сервере Angular (порт 4200) с прокси /api на backend.
const isProd = process.env.NODE_ENV === 'production';

@Module({
  imports: [
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com
    ObserveModule.forRoot({
      appKey: 'YOUR_APP_KEY',
      appSecret: 'YOUR_APP_SECRET',
      serviceId: 'kaufman-bot',
    }),
    PrismaModule,
    SeedModule,
    // В prod (start-prod.sh) собранный Angular-фронт раздаётся бэкендом как
    // статика. Сборка лежит в backend/client/browser (Angular outputPath
    // '../backend/client'). Путь строится от dist/app.module.js, поэтому '..'
    // ведёт в backend, затем 'client/browser'. API и Swagger исключены,
    // иначе wildcard-fallback модуля отдавал бы им index.html вместо ответов API.
    ...(isProd
      ? [
          ServeStaticModule.forRoot({
            rootPath: join(import.meta.dirname, '..', 'client', 'browser'),
            exclude: ['/api/{*path}', '/swagger/{*path}'],
          }),
        ]
      : []),
  ],
  controllers: [
    TimeController,
    HealthController,
    AuthController,
    ApiKeysController,
    AdminUsersController,
    AdminUserTargetController,
    ChatController,
    MockBotController,
    ButtonPresetsController,
    TelegramBotsController,
    TelegramLaunchController,
    TelegramLoginController,
    TelegramWebhookController,
    TaxiCatalogController,
    TaxiOrdersController,
    TaxiPriceMatrixController,
    TaxiPricingController,
  ],
  providers: [
    // Global filter: maps domain AppError kinds to HTTP statuses with the
    // verbatim message texts (design D3 of the backend-style-guide change).
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    ApiKeysService,
    AuthService,
    ButtonPresetsService,
    ChatEventsService,
    ChatService,
    MessageChannelService,
    MockBotService,
    UsersService,
    TelegramBotsService,
    TelegramBindingService,
    TelegramBridgeService,
    TelegramLoginService,
    TelegramSenderRegistry,
    DevTunnelService,
    TelegramPollingService,
    TelegramWebhookService,
    {
      provide: BOT_WEBHOOK_SYNC_PORT,
      // The crud TelegramBotsController triggers webhook maintenance through
      // this port; the implementation is the domain bridge (design D2).
      useExisting: TelegramWebhookService,
    },
    TaxiCarAssignmentService,
    TaxiCarsService,
    TaxiCitiesService,
    TaxiDriversService,
    TaxiDynamicOptionsService,
    TaxiDynamicStepsService,
    TaxiExtraServicesService,
    TaxiOrdersService,
    TaxiPriceMatrixService,
    TaxiPricingService,
    // Bot plugins: each plugin is instantiated as its own provider and then
    // aggregated once under the shared BOT_PLUGINS token. Nest does not merge
    // several providers of one token into an array (the last one would win),
    // so the token is provided via a factory — the inject list order below is
    // the dispatch priority (first match wins). Registering a new plugin
    // today means editing this factory; decoupled auto-registration
    // (decorator + discovery, no AppModule edits) is deferred — see BACKLOG.md.
    BotPluginsService,
    PingPongPlugin,
    TimePlugin,
    SettingsPlugin,
    TaxiPlugin,
    TelegramAuthPlugin,
    {
      provide: TELEGRAM_BOT_UPDATE_HANDLERS,
      useFactory: (auth: TelegramAuthPlugin) => [auth],
      inject: [TelegramAuthPlugin],
    },
    {
      provide: BOT_PLUGINS,
      useFactory: (
        pingPong: PingPongPlugin,
        time: TimePlugin,
        settings: SettingsPlugin,
        taxi: TaxiPlugin,
      ) => [pingPong, time, settings, taxi],
      inject: [PingPongPlugin, TimePlugin, SettingsPlugin, TaxiPlugin],
    },
  ],
})
export class AppModule {}
