/**
 * Human-readable error texts keyed by the same names as `error-codes.ts`.
 * Static strings and builder functions keep the exact wording the API has
 * always returned (e2e suites assert texts verbatim); builders carry only
 * parameters that were interpolated at the throw site. The table is
 * dependency-free so future locale tables can replace it wholesale.
 */
export const ERROR_MESSAGES = {
  // Generic field validation shared by the crud helpers and schemas.
  VALIDATION_NON_EMPTY_STRING: (field: string) =>
    `${field} must be a non-empty string`,
  VALIDATION_MAX_LENGTH: (field: string, max: number) =>
    `${field} must be at most ${max} characters`,
  VALIDATION_NON_NEGATIVE_INT: (field: string) =>
    `${field} must be a non-negative integer`,
  VALIDATION_POSITIVE_INT: (field: string) =>
    `${field} must be a positive integer`,
  VALIDATION_HH_MM: 'time must be in HH:MM format (00:00..23:59)',
  VALIDATION_BOOLEAN: (field: string) => `${field} must be a boolean`,
  // requireExisting helper (crud.service.ts).
  COMMON_NOT_FOUND: (label: string) => `${label} not found`,
  // API keys.
  API_KEY_NOT_FOUND: 'API key not found',
  API_KEY_NOT_OWNED: 'API key belongs to another user',
  API_KEY_NAME_REQUIRED: 'Key name is required',
  API_KEY_EXPIRES_AT_INVALID: 'expiresAt must be an ISO-8601 date-time string',
  // Button presets.
  PRESET_BUTTONS_REQUIRED: 'Preset requires at least one button',
  PRESET_UPDATE_EMPTY: 'Update requires name and/or buttons to be provided',
  PRESET_NOT_FOUND: 'Preset not found',
  PRESET_NAME_EMPTY: 'Preset name cannot be empty',
  PRESET_NAME_TOO_LONG: (max: number) =>
    `Preset name exceeds ${max} characters`,
  // Taxi catalog: cars, cities, extra services, dynamic steps/options, price matrix.
  TAXI_CAR_NOT_FOUND: 'Car not found',
  TAXI_CAR_FEATURE_IDS_INVALID:
    'featureServiceIds must be an array of service ids',
  TAXI_CAR_FEATURE_IDS_EMPTY:
    'featureServiceIds must be an array of non-empty service ids',
  TAXI_CAR_FEATURE_SERVICE_NOT_FOUND: 'Car-feature service not found',
  TAXI_CAR_SERVICE_NOT_FEATURE: (name: string) =>
    `Service "${name}" is not a car feature`,
  TAXI_CAR_BUSY: 'Car is busy with an active taxi order and cannot be deleted',
  TAXI_CAR_NAME_CONFLICT: (plate: string) =>
    `License plate already exists: "${plate}"`,
  TAXI_CITY_REFERENCED:
    'City is referenced by submitted taxi orders and cannot be deleted',
  TAXI_CITY_NAME_CONFLICT: (name: string) =>
    `City name already exists: "${name}"`,
  TAXI_SERVICE_NAME_CONFLICT: (name: string) =>
    `Service name already exists: "${name}"`,
  TAXI_OPTIONS_REQUIRE_STEP:
    'Options must be created under a step (POST /taxi/dynamic-steps/:id/options)',
  TAXI_STEP_SYSTEM: (title: string) =>
    `System step "${title}" cannot be deleted`,
  TAXI_PRICE_NON_NEGATIVE: 'price must be a non-negative integer',
  TAXI_PRICE_CITIES_SAME: 'fromCityId and toCityId must be different cities',
  TAXI_CITY_NOT_FOUND: 'City not found',
  // Telegram bots (crud).
  TELEGRAM_BOT_NOT_FOUND: 'Telegram bot not found',
  TELEGRAM_BOT_UPDATE_EMPTY:
    'Update requires at least one of name, botToken, botUsername, pluginType, isLoginActive, settings, isActive',
  TELEGRAM_BOT_NAME_EMPTY: 'Bot name cannot be empty',
  TELEGRAM_BOT_NAME_TOO_LONG: (max: number) =>
    `Bot name exceeds ${max} characters`,
  TELEGRAM_BOT_TOKEN_EMPTY: 'Bot token cannot be empty',
  TELEGRAM_BOT_TOKEN_TOO_LONG: (max: number) =>
    `Bot token exceeds ${max} characters`,
  TELEGRAM_BOT_USERNAME_TOO_LONG: (max: number) =>
    `Bot username exceeds ${max} characters`,
  TELEGRAM_BOT_SETTINGS_INVALID: 'settings must be a JSON object or null',
  TELEGRAM_BOT_PLUGIN_TYPE_INVALID:
    'pluginType must be one of: CHAT, AUTH, MIXED',
  TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE:
    'Bot can be login active only when pluginType is AUTH or MIXED, isActive is true and botUsername is set',
  // Users.
  USER_SELF_DELETE_FORBIDDEN: 'You cannot delete your own account',
  USER_NOT_FOUND: 'User not found',
  USER_ROLE_INVALID: (allowed: string[]) =>
    `role must be one of: ${allowed.join(', ')}`,
  // Auth.
  AUTH_EMAIL_TAKEN: 'User with this e-mail already exists',
  AUTH_API_KEY_REQUIRED: 'API key is required',
  AUTH_API_KEY_INVALID: 'Invalid API key',
  AUTH_LANGUAGE_UNSUPPORTED: (allowed: string[]) =>
    `Unsupported language: expected one of ${allowed.join(', ')}`,
  AUTH_TIMEZONE_EMPTY: 'timezone must be a non-empty IANA time zone or null',
  AUTH_TIMEZONE_INVALID: (value: string) =>
    `timezone must be a valid IANA time zone, received "${value}"`,
  AUTH_EMAIL_INVALID: 'A valid e-mail is required',
  AUTH_PASSWORD_TOO_SHORT: (min: number) =>
    `Password must be at least ${min} characters`,
  // Chat.
  CHAT_MESSAGE_EMPTY: 'Message content cannot be empty',
  CHAT_MESSAGE_TOO_LONG: (max: number) =>
    `Message content exceeds maximum length of ${max} characters`,
  CHAT_CALLBACK_EMPTY: 'callbackData cannot be empty',
  CHAT_CALLBACK_TOO_LONG: (max: number) =>
    `callbackData exceeds maximum length of ${max} characters`,
  CHAT_CONVERSATION_NOT_FOUND: 'Conversation not found for this user',
  CHAT_TRANSPORT_DISABLED:
    'Telegram bot is disabled — switch the bot on or change your target',
  // Mock bot console.
  MOCK_REPLY_EMPTY: 'Reply must contain text or at least one button',
  MOCK_REPLY_TOO_LONG: (max: number) =>
    `Reply content exceeds maximum length of ${max} characters`,
  MOCK_REPLY_TARGET_INVALID:
    'Reply target must be an existing USER message of this conversation',
  // Taxi orders and pricing.
  TAXI_ORDER_STATUS_INVALID:
    'status must be one of NEW, CONFIRMED, COMPLETED, CANCELLED',
  TAXI_ORDER_NOT_FOUND: 'Order not found',
  TAXI_WIZARD_FORBIDDEN: 'Wizard drafts cannot be managed here',
  TAXI_AUTO_CALC_CITIES: 'Auto-calc requires at least two active cities',
  TAXI_AUTO_CALC_EXTREME:
    'Extreme cities have the same km marker; auto-calc is impossible',
  // Telegram binding / launch.
  TELEGRAM_LAUNCH_MOCK_TARGET:
    'Cannot launch: user target is mock-server (no bot assigned)',
  TELEGRAM_LAUNCH_NO_USERNAME: 'Cannot launch: bot has no username configured',
  // Telegram login (public browser session exchange).
  TELEGRAM_LOGIN_UNAVAILABLE: 'Telegram login is unavailable',
  TELEGRAM_LOGIN_SESSION_NOT_FOUND: 'Telegram login session not found',
  // Buttons (presets payload, bot replies).
  BUTTONS_NOT_ARRAY: 'Buttons must be an array',
  BUTTONS_TOO_MANY: (max: number) => `Too many buttons: maximum ${max} allowed`,
  BUTTON_ITEM_SHAPE: (index: number) =>
    `Button #${index + 1} must be an object with title and callbackData`,
  BUTTON_TITLE_EMPTY: (index: number) =>
    `Button #${index + 1}: title must be a non-empty string`,
  BUTTON_TITLE_TOO_LONG: (index: number, max: number) =>
    `Button #${index + 1}: title exceeds ${max} characters`,
  BUTTON_CALLBACK_EMPTY: (index: number) =>
    `Button #${index + 1}: callbackData must be a non-empty string`,
  BUTTON_CALLBACK_TOO_LONG: (index: number, max: number) =>
    `Button #${index + 1}: callbackData exceeds ${max} characters`,
  // Fallback for errors without a domain rule (global filter).
  INTERNAL_SERVER_ERROR: 'Internal server error',
} as const;
