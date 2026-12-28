/** E-mail shape used by registration/login and profile validation. */
export const AUTH_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Minimum password length enforced by the registration endpoint. */
export const MIN_PASSWORD_LENGTH = 8;

/** Name of the key issued automatically on registration. */
export const DEFAULT_KEY_NAME = 'Default key';

/** Name of the key issued on a successful Telegram login. */
export const TELEGRAM_LOGIN_KEY_NAME = 'Telegram login';
