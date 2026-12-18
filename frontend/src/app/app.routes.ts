import { Routes } from '@angular/router';
import {
  redirectIfAuthenticatedGuard,
  requireAdminGuard,
  requireAuthGuard,
} from './auth.guard';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () =>
      import('./domain/login/login.component').then((m) => m.LoginComponent),
    canActivate: [redirectIfAuthenticatedGuard],
  },
  {
    path: 'chat',
    loadComponent: () =>
      import('./domain/chat/chat.component').then((m) => m.ChatComponent),
    canActivate: [requireAuthGuard],
  },
  {
    path: 'mock-bot',
    loadComponent: () =>
      import('./domain/mock-bot/mock-bot.component').then(
        (m) => m.MockBotComponent,
      ),
    canActivate: [requireAdminGuard],
  },
  {
    path: 'telegram-bots',
    loadComponent: () =>
      import('./crud/telegram-bots-admin/telegram-bots-admin.component').then(
        (m) => m.TelegramBotsAdminComponent,
      ),
    canActivate: [requireAdminGuard],
  },
  {
    // Taxi admin section (design D8): the layout shell guards the whole
    // subtree — children inherit `canActivate`, so no per-page guards needed.
    path: 'taxi',
    loadComponent: () =>
      import('./crud/taxi/taxi-admin-layout.component').then(
        (m) => m.TaxiAdminLayoutComponent,
      ),
    canActivate: [requireAdminGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'cities' },
      {
        path: 'cities',
        loadComponent: () =>
          import('./crud/taxi/cities.component').then(
            (m) => m.TaxiCitiesComponent,
          ),
      },
      {
        path: 'services',
        loadComponent: () =>
          import('./crud/taxi/services.component').then(
            (m) => m.TaxiServicesComponent,
          ),
      },
      {
        path: 'departure-slots',
        loadComponent: () =>
          import('./crud/taxi/departure-slots.component').then(
            (m) => m.TaxiDepartureSlotsComponent,
          ),
      },
      {
        path: 'passenger-options',
        loadComponent: () =>
          import('./crud/taxi/passenger-options.component').then(
            (m) => m.TaxiPassengerOptionsComponent,
          ),
      },
      {
        path: 'drivers',
        loadComponent: () =>
          import('./crud/taxi/drivers.component').then(
            (m) => m.TaxiDriversComponent,
          ),
      },
      {
        path: 'prices',
        loadComponent: () =>
          import('./domain/taxi/prices.component').then(
            (m) => m.TaxiPricesComponent,
          ),
      },
      {
        path: 'orders',
        loadComponent: () =>
          import('./domain/taxi/orders.component').then(
            (m) => m.TaxiOrdersComponent,
          ),
      },
    ],
  },
  {
    path: '',
    loadComponent: () =>
      import('./domain/dashboard/dashboard.component').then(
        (m) => m.DashboardComponent,
      ),
  },
  {
    path: '**',
    redirectTo: '',
  },
];
