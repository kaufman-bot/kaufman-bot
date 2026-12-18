import type { ArgumentsHost } from '@nestjs/common';
import { BadRequestException, HttpStatus, Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from './app-error.js';
import { ERROR_CODES } from './error-codes.js';
import { ERROR_MESSAGES } from './error-messages.js';
import { HttpExceptionFilter } from './http-exception.filter.js';

/** Builds an ArgumentsHost around mock `status`/`json` response spies. */
function createHost() {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const host = {
    switchToHttp: () => ({ getResponse: () => ({ status }) }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

describe('HttpExceptionFilter', () => {
  const filter = new HttpExceptionFilter();

  it('maps every domain error kind to its HTTP status with the verbatim message', () => {
    const cases = [
      {
        error: new ValidationError(
          ERROR_CODES.AUTH_EMAIL_INVALID,
          ERROR_MESSAGES.AUTH_EMAIL_INVALID,
        ),
        status: HttpStatus.BAD_REQUEST,
        errorText: 'Bad Request',
      },
      {
        error: new UnauthorizedError(
          ERROR_CODES.AUTH_API_KEY_INVALID,
          ERROR_MESSAGES.AUTH_API_KEY_INVALID,
        ),
        status: HttpStatus.UNAUTHORIZED,
        errorText: 'Unauthorized',
      },
      {
        error: new ForbiddenError(
          ERROR_CODES.USER_SELF_DELETE_FORBIDDEN,
          ERROR_MESSAGES.USER_SELF_DELETE_FORBIDDEN,
        ),
        status: HttpStatus.FORBIDDEN,
        errorText: 'Forbidden',
      },
      {
        error: new NotFoundError(
          ERROR_CODES.CHAT_CONVERSATION_NOT_FOUND,
          ERROR_MESSAGES.CHAT_CONVERSATION_NOT_FOUND,
        ),
        status: HttpStatus.NOT_FOUND,
        errorText: 'Not Found',
      },
      {
        error: new ConflictError(
          ERROR_CODES.AUTH_EMAIL_TAKEN,
          ERROR_MESSAGES.AUTH_EMAIL_TAKEN,
        ),
        status: HttpStatus.CONFLICT,
        errorText: 'Conflict',
      },
    ];

    for (const c of cases) {
      const { host, status, json } = createHost();
      filter.catch(c.error, host);
      expect(status).toHaveBeenCalledWith(c.status);
      expect(json).toHaveBeenCalledWith({
        statusCode: c.status,
        message: c.error.message,
        error: c.errorText,
      });
    }
  });

  it('passes Nest HttpExceptions through with their default body', () => {
    const { host, status, json } = createHost();
    const exception = new BadRequestException(
      'Message content cannot be empty',
    );

    filter.catch(exception, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(json).toHaveBeenCalledWith(exception.getResponse());
  });

  it('answers unknown errors with a 500 and no internals, logging details', () => {
    const logSpy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    const { host, status, json } = createHost();

    filter.catch(new Error('secret boom'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(json).toHaveBeenCalledWith({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: ERROR_MESSAGES.INTERNAL_SERVER_ERROR,
      error: 'Internal Server Error',
    });
    const body = json.mock.calls[0][0] as { message: string };
    expect(body.message).not.toContain('secret boom');
    expect(logSpy).toHaveBeenCalledTimes(1);
    logSpy.mockRestore();
  });
});
