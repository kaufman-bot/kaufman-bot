import { Logger } from '@nestjs/common';
import { Bot } from 'grammy';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { SocksProxyAgent } from 'socks-proxy-agent';

/** Environment variable holding the proxy URL for Telegram Bot API calls. */
export const TELEGRAM_PROXY_URL_ENV = 'TELEGRAM_PROXY_URL';

const logger = new Logger('TelegramBotFactory');

const HTTP_PROXY_PROTOCOLS = new Set(['http:', 'https:']);
const SOCKS_PROXY_PROTOCOLS = new Set([
  'socks:',
  'socks4:',
  'socks4a:',
  'socks5:',
  'socks5h:',
]);

/**
 * Builds a node-fetch compatible agent for the configured proxy URL. The URL
 * may embed credentials (`http://user:pass@host:port`), so it is never echoed
 * in error messages.
 */
function createProxyAgent(proxyUrl: string): {
  agent: HttpsProxyAgent<string> | SocksProxyAgent;
  description: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(proxyUrl);
  } catch {
    throw new Error(
      `${TELEGRAM_PROXY_URL_ENV} must be a valid proxy URL (e.g. http://host:port or socks5://host:port)`,
    );
  }
  const port = parsed.port ? `:${parsed.port}` : '';
  const auth = parsed.username || parsed.password ? ' (with auth)' : '';
  const endpoint = `${parsed.protocol}//${parsed.hostname}${port}${auth}`;
  if (HTTP_PROXY_PROTOCOLS.has(parsed.protocol)) {
    return {
      agent: new HttpsProxyAgent(proxyUrl),
      description: `${endpoint} (HTTP CONNECT)`,
    };
  }
  if (SOCKS_PROXY_PROTOCOLS.has(parsed.protocol)) {
    return {
      agent: new SocksProxyAgent(proxyUrl),
      description: `${endpoint} (SOCKS)`,
    };
  }
  throw new Error(
    `${TELEGRAM_PROXY_URL_ENV} uses unsupported protocol "${parsed.protocol}" (supported: http, https, socks, socks4, socks4a, socks5, socks5h)`,
  );
}

/**
 * Creates a grammY Bot instance. When `TELEGRAM_PROXY_URL` is set, every Bot
 * API request (webhook sync and outgoing messages) goes through that HTTP(S)
 * or SOCKS proxy; otherwise requests are sent directly.
 */
export function createTelegramBot(token: string, context = 'bot'): Bot {
  const proxyUrl = process.env[TELEGRAM_PROXY_URL_ENV]?.trim();
  if (!proxyUrl) {
    logger.log(
      `Telegram proxy disabled for ${context}: ${TELEGRAM_PROXY_URL_ENV} is empty, using direct connection`,
    );
    return new Bot(token);
  }
  const { agent, description } = createProxyAgent(proxyUrl);
  logger.log(
    `Telegram proxy enabled for ${context}: ${description}; routing Telegram Bot API requests through proxy`,
  );
  return new Bot(token, { client: { baseFetchConfig: { agent } } });
}
