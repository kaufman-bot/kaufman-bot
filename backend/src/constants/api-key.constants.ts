/** Header name used to pass the API key (validated by ApiKeyGuard). */
export const X_API_KEY = 'x-api-key';

/** Number of leading characters of a secret that stay visible. */
export const MASK_LENGTH = 8;

/**
 * Accepted shape of every time value of this API: an ISO-8601 date-time
 * string (optional milliseconds, optional UTC offset).
 */
export const ISO_8601 =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})?$/;
