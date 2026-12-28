import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  LOGIN_NOT_ELIGIBLE_MESSAGE,
  TelegramBotsSource,
} from './telegram-bots-admin.service';

const BOTS_ENDPOINT = '/api/v1/telegram/bots';

describe('TelegramBotsSource', () => {
  let source: TelegramBotsSource;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        TelegramBotsSource,
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    source = TestBed.inject(TelegramBotsSource);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('sends pluginType and isLoginActive on create and reloads the list', async () => {
    const promise = source.createBot({
      name: 'Auth bot',
      botToken: '123:abc',
      botUsername: 'auth_bot',
      pluginType: 'AUTH',
      isLoginActive: true,
    });

    const post = httpMock.expectOne(BOTS_ENDPOINT);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({
      name: 'Auth bot',
      botToken: '123:abc',
      botUsername: 'auth_bot',
      pluginType: 'AUTH',
      isLoginActive: true,
    });
    post.flush({ id: 'bot-1' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    httpMock.expectOne(BOTS_ENDPOINT).flush([]);

    await promise;
    expect(source.items()).toEqual([]);
  });

  it('sends isLoginActive on update', async () => {
    const promise = source.updateBot('bot-1', { isLoginActive: true });

    const patch = httpMock.expectOne(`${BOTS_ENDPOINT}/bot-1`);
    expect(patch.request.method).toBe('PATCH');
    expect(patch.request.body).toEqual({ isLoginActive: true });
    patch.flush({ id: 'bot-1' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    httpMock.expectOne(BOTS_ENDPOINT).flush([]);

    await promise;
  });

  it('maps the backend login-eligibility rejection to a Russian message', async () => {
    const promise = source.updateBot('bot-1', { isLoginActive: true });

    httpMock.expectOne(`${BOTS_ENDPOINT}/bot-1`).flush(
      {
        statusCode: 400,
        message:
          'Bot can be login active only when pluginType is AUTH, isActive is true and botUsername is set',
        error: 'Bad Request',
      },
      { status: 400, statusText: 'Bad Request' },
    );

    await expect(promise).rejects.toThrow(LOGIN_NOT_ELIGIBLE_MESSAGE);
  });

  it('falls back to the shared API error mapping for other write failures', async () => {
    const promise = source.updateBot('bot-missing', { isLoginActive: true });

    httpMock
      .expectOne(`${BOTS_ENDPOINT}/bot-missing`)
      .flush(
        {
          statusCode: 404,
          message: 'Telegram bot not found',
          error: 'Not Found',
        },
        { status: 404, statusText: 'Not Found' },
      );

    await expect(promise).rejects.toThrow('Ресурс не найден');
  });
});
