import type { ExceptionFilter } from '@nestjs/common';
import {
  ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { AppError, AppErrorKind } from './app-error.js';
import { ERROR_MESSAGES } from './error-messages.js';

/** HTTP status per domain error kind. */
const KIND_STATUS: Record<AppErrorKind, number> = {
  VALIDATION: HttpStatus.BAD_REQUEST,
  UNAUTHORIZED: HttpStatus.UNAUTHORIZED,
  FORBIDDEN: HttpStatus.FORBIDDEN,
  NOT_FOUND: HttpStatus.NOT_FOUND,
  CONFLICT: HttpStatus.CONFLICT,
};

/** Reason phrase per status, mirroring Nest's default error bodies. */
const STATUS_TEXT: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'Bad Request',
  [HttpStatus.UNAUTHORIZED]: 'Unauthorized',
  [HttpStatus.FORBIDDEN]: 'Forbidden',
  [HttpStatus.NOT_FOUND]: 'Not Found',
  [HttpStatus.CONFLICT]: 'Conflict',
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'Internal Server Error',
};

/** Minimal structural type of the HTTP response the filter writes to. */
interface JsonResponse {
  status(code: number): { json(body: unknown): void };
}

/**
 * Global exception filter: the single place where domain `AppError`s are
 * mapped to HTTP responses — status per error kind, body in the standard
 * `{ statusCode, message, error }` shape with the verbatim message text.
 * Nest's own `HttpException`s (guards, framework) pass through unchanged;
 * anything else becomes a 500 without internals (details go to the server
 * log). Registered via `APP_FILTER` in `AppModule`.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<JsonResponse>();

    if (exception instanceof HttpException) {
      response.status(exception.getStatus()).json(exception.getResponse());
      return;
    }

    if (exception instanceof AppError) {
      const status = KIND_STATUS[exception.kind];
      response.status(status).json({
        statusCode: status,
        message: exception.message,
        error: STATUS_TEXT[status],
      });
      return;
    }

    this.logger.error(
      exception instanceof Error ? exception.stack : String(exception),
    );
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: ERROR_MESSAGES.INTERNAL_SERVER_ERROR,
      error: STATUS_TEXT[HttpStatus.INTERNAL_SERVER_ERROR],
    });
  }
}
