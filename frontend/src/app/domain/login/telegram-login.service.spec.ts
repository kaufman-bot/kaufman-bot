import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { SessionService, type AuthProfile } from '../../session.service';
import {
  TELEGRAM_LOGIN_POLL_INTERVAL_MS,
  TelegramLoginService,
} from './telegram-login.service';

describe('TelegramLoginService', () => {
  const profile: AuthProfile = {
    user: {
      id: 'user-1',
      email: 'telegram-42@telegram.local',
      role: 'USER',
      isActive: true,
      timezone: 'Europe/Moscow',
    },
    apiKey: {
      id: 'key-1',
      name: 'Telegram login',
      key: 'sk-…',
      isActive: true,
      expiresAt: null,
    },
  };

  let service: TelegramLoginService;
  let httpMock: HttpTestingController;
  let sessionMock: { login: jest.Mock };
  let routerMock: { navigateByUrl: jest.Mock };
  let openSpy: jest.SpyInstance;

  const sessionCreated = (expiresInMs = 600_000) => ({
    hash: 'raw-hash',
    url: 'https://t.me/auth_bot?start=raw-hash',
    botUsername: 'auth_bot',
    expiresAt: new Date(Date.now() + expiresInMs).toISOString(),
  });

  beforeEach(() => {
    sessionMock = { login: jest.fn().mockReturnValue(of(profile)) };
    routerMock = { navigateByUrl: jest.fn() };

    TestBed.configureTestingModule({
      providers: [
        TelegramLoginService,
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionService, useValue: sessionMock },
        { provide: Router, useValue: routerMock },
      ],
    });

    service = TestBed.inject(TelegramLoginService);
    httpMock = TestBed.inject(HttpTestingController);
    openSpy = jest.spyOn(window, 'open').mockImplementation(() => null);
  });

  afterEach(() => {
    service.cancel();
    httpMock.verify();
    jest.restoreAllMocks();
  });

  it('loads the public config once and exposes the active bot', () => {
    service.loadConfig();
    service.loadConfig();

    const req = httpMock.expectOne('/api/v1/auth/telegram');
    expect(req.request.method).toBe('GET');
    req.flush({
      enabled: true,
      botName: 'Auth Bot',
      botUsername: 'auth_bot',
    });

    expect(service.enabled()).toBe(true);
    expect(service.botName()).toBe('Auth Bot');
    expect(service.botUsername()).toBe('auth_bot');

    service.loadConfig();
    httpMock.expectNone('/api/v1/auth/telegram');
  });

  it('treats a config load error as disabled', () => {
    service.loadConfig();

    httpMock
      .expectOne('/api/v1/auth/telegram')
      .flush('boom', { status: 500, statusText: 'Server Error' });

    expect(service.enabled()).toBe(false);
    expect(service.botName()).toBeNull();
    expect(service.botUsername()).toBeNull();
  });

  it('creates a session, opens the deep-link and logs in after CONFIRMED', fakeAsync(() => {
    service.startLogin();
    expect(service.status()).toBe('waiting');

    const createReq = httpMock.expectOne('/api/v1/auth/telegram/sessions');
    expect(createReq.request.method).toBe('POST');
    createReq.flush(sessionCreated());

    expect(openSpy).toHaveBeenCalledWith(
      'https://t.me/auth_bot?start=raw-hash',
      '_blank',
      'noopener,noreferrer',
    );

    const firstPoll = httpMock.expectOne(
      '/api/v1/auth/telegram/sessions/raw-hash',
    );
    expect(firstPoll.request.method).toBe('GET');
    firstPoll.flush({ status: 'PENDING' });
    expect(service.status()).toBe('waiting');

    tick(TELEGRAM_LOGIN_POLL_INTERVAL_MS);
    const secondPoll = httpMock.expectOne(
      '/api/v1/auth/telegram/sessions/raw-hash',
    );
    secondPoll.flush({ status: 'CONFIRMED', apiKey: 'sk-login-key' });

    expect(sessionMock.login).toHaveBeenCalledWith('sk-login-key');
    expect(service.status()).toBe('idle');
    expect(service.error()).toBeNull();
    expect(routerMock.navigateByUrl).toHaveBeenCalledWith('/chat');

    // Polling stops after a terminal status.
    tick(TELEGRAM_LOGIN_POLL_INTERVAL_MS * 5);
    httpMock.expectNone('/api/v1/auth/telegram/sessions/raw-hash');
    service.cancel();
  }));

  it('reports a login failure when SessionService rejects the issued key', fakeAsync(() => {
    sessionMock.login.mockReturnValue(of(null));

    service.startLogin();
    httpMock
      .expectOne('/api/v1/auth/telegram/sessions')
      .flush(sessionCreated());
    httpMock
      .expectOne('/api/v1/auth/telegram/sessions/raw-hash')
      .flush({ status: 'CONFIRMED', apiKey: 'sk-bad' });

    expect(service.status()).toBe('error');
    expect(service.error()).toContain('Не удалось войти');
    expect(routerMock.navigateByUrl).not.toHaveBeenCalled();
    service.cancel();
  }));

  it('stops polling and reports expiry when the poll returns EXPIRED', () => {
    service.startLogin();
    httpMock
      .expectOne('/api/v1/auth/telegram/sessions')
      .flush(sessionCreated());
    httpMock
      .expectOne('/api/v1/auth/telegram/sessions/raw-hash')
      .flush({ status: 'EXPIRED' });

    expect(service.status()).toBe('error');
    expect(service.error()).toContain('истекло');
    expect(sessionMock.login).not.toHaveBeenCalled();
    httpMock.expectNone('/api/v1/auth/telegram/sessions/raw-hash');
  });

  it('stops polling and reports an error when the poll returns CONSUMED', () => {
    service.startLogin();
    httpMock
      .expectOne('/api/v1/auth/telegram/sessions')
      .flush(sessionCreated());
    httpMock
      .expectOne('/api/v1/auth/telegram/sessions/raw-hash')
      .flush({ status: 'CONSUMED' });

    expect(service.status()).toBe('error');
    expect(service.error()).toContain('уже использована');
    expect(sessionMock.login).not.toHaveBeenCalled();
  });

  it('stops polling locally when the session expiresAt elapses', fakeAsync(() => {
    service.startLogin();
    httpMock
      .expectOne('/api/v1/auth/telegram/sessions')
      .flush(sessionCreated(5000));

    httpMock
      .expectOne('/api/v1/auth/telegram/sessions/raw-hash')
      .flush({ status: 'PENDING' });

    tick(TELEGRAM_LOGIN_POLL_INTERVAL_MS);
    httpMock
      .expectOne('/api/v1/auth/telegram/sessions/raw-hash')
      .flush({ status: 'PENDING' });

    tick(TELEGRAM_LOGIN_POLL_INTERVAL_MS);
    httpMock
      .expectOne('/api/v1/auth/telegram/sessions/raw-hash')
      .flush({ status: 'PENDING' });

    tick(1500);
    expect(service.status()).toBe('error');
    expect(service.error()).toContain('истекло');

    tick(TELEGRAM_LOGIN_POLL_INTERVAL_MS * 3);
    httpMock.expectNone('/api/v1/auth/telegram/sessions/raw-hash');
  }));

  it('reports an error when session creation fails and never polls', () => {
    service.startLogin();

    httpMock
      .expectOne('/api/v1/auth/telegram/sessions')
      .flush(
        { message: 'Telegram login is unavailable' },
        { status: 400, statusText: 'Bad Request' },
      );

    expect(service.status()).toBe('error');
    expect(service.error()).toContain('Не удалось начать вход');
    expect(openSpy).not.toHaveBeenCalled();
    httpMock.expectNone('/api/v1/auth/telegram/sessions/raw-hash');
  });

  it('reports an error when a status poll fails and stops polling', fakeAsync(() => {
    service.startLogin();
    httpMock
      .expectOne('/api/v1/auth/telegram/sessions')
      .flush(sessionCreated());

    httpMock
      .expectOne('/api/v1/auth/telegram/sessions/raw-hash')
      .flush('boom', { status: 500, statusText: 'Server Error' });

    expect(service.status()).toBe('error');
    expect(service.error()).toContain('Ошибка входа через Telegram');

    tick(TELEGRAM_LOGIN_POLL_INTERVAL_MS * 3);
    httpMock.expectNone('/api/v1/auth/telegram/sessions/raw-hash');
  }));

  it('stops polling on cancel', fakeAsync(() => {
    service.startLogin();
    httpMock
      .expectOne('/api/v1/auth/telegram/sessions')
      .flush(sessionCreated());
    httpMock
      .expectOne('/api/v1/auth/telegram/sessions/raw-hash')
      .flush({ status: 'PENDING' });

    service.cancel();
    expect(service.status()).toBe('idle');
    expect(service.error()).toBeNull();

    tick(TELEGRAM_LOGIN_POLL_INTERVAL_MS * 3);
    httpMock.expectNone('/api/v1/auth/telegram/sessions/raw-hash');
  }));
});
