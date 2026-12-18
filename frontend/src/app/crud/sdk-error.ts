/**
 * API failure carrying a human-readable Russian message. The wording mirrors
 * `utils/api-error.ts` (which works on `HttpErrorResponse`): the hey-api client
 * throws plain result fields instead, so the mapping is repeated here.
 */
export class TaxiApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'TaxiApiError';
  }
}

/** Pulls the `message` out of an `ApiErrorDto` body (string or string[]). */
function extractMessage(body: unknown): string | null {
  if (!body || typeof body !== 'object') {
    return null;
  }
  const message = (body as { message?: unknown }).message;
  if (typeof message === 'string' && message.trim()) {
    return message.trim();
  }
  if (Array.isArray(message)) {
    const parts = message.filter(
      (item): item is string => typeof item === 'string' && !!item.trim(),
    );
    if (parts.length > 0) {
      return parts.join(', ');
    }
  }
  return null;
}

/** Maps an SDK failure to the same wording as `describeApiError`. */
function describeSdkError(error: unknown, response?: Response): string {
  if (!response) {
    return 'Сервер недоступен — проверьте, что бэкенд запущен';
  }
  if (response.status === 401 || response.status === 403) {
    return 'API-ключ недействителен, отозван или истёк';
  }
  if (response.status === 404) {
    return 'Ресурс не найден';
  }
  if (response.status >= 500) {
    return 'Ошибка на сервере, попробуйте позже';
  }
  return extractMessage(error) ?? `Ошибка запроса (${response.status})`;
}

/** Unwraps the hey-api `{ data | error }` result into plain data or TaxiApiError. */
export async function unwrap<T>(
  result: Promise<{ data?: T; error?: unknown; response?: Response }>,
): Promise<T> {
  const res = await result;
  if (res.error !== undefined) {
    throw new TaxiApiError(
      describeSdkError(res.error, res.response),
      res.response?.status,
    );
  }
  return res.data as T;
}
