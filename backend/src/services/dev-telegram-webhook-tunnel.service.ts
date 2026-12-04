import { Injectable, Logger } from '@nestjs/common';

/** Public tunnel hosts `tuna` hands out (default and short domains). */
const TUNA_TUNNEL_URL_PATTERN =
  /https:\/\/[a-z0-9._-]+\.(?:tuna\.am|2na\.am)(?::\d+)?/i;

/** Any https URL — used only for lines that explicitly name the tunnel URL. */
const TUNA_ANY_URL_PATTERN = /https:\/\/[^\s"']+/;

/** Lines that mention the public address, for custom `--domain` hosts. */
const TUNA_URL_HINT_PATTERN = /\b(public|url|forwarding)\b/i;

/** Fallback wait window for `tuna` to print its public URL. */
const DEFAULT_URL_WAIT_MS = 60_000;

/**
 * Dev-only helper that starts a `tuna.am` HTTP tunnel to the local dev server
 * and reports its public base URL. Every outcome is logged — including the raw
 * `tuna` banner lines and the URL we extracted — so the dev tunnel address is
 * visible in the backend log without digging into pm2 tunnel logs.
 */
@Injectable()
export class DevTelegramWebhookTunnelService {
  private readonly logger = new Logger(DevTelegramWebhookTunnelService.name);
  private cachedBaseUrl?: string | null;

  async ensureTunnelStarted(): Promise<string | null> {
    if (this.cachedBaseUrl !== undefined) {
      return this.cachedBaseUrl;
    }

    const appEnv = process.env.APP_ENV;
    const enabled = process.env.TELEGRAM_WEBHOOK_DEV_TUNNEL_ENABLED;

    if (appEnv !== 'development') {
      this.cachedBaseUrl = null;
      return null;
    }

    if (enabled !== 'true') {
      this.cachedBaseUrl = null;
      return null;
    }

    // `tuna` is authenticated either by TUNA_API_KEY or by the CLI session
    // stored in ~/.config/tuna/credentials.json — an absent key is therefore
    // not a reason to skip the tunnel, it only changes which one is used.
    if (!process.env.TUNA_API_KEY) {
      this.logger.log(
        'TUNA_API_KEY is not set — tuna will use the local CLI session (~/.config/tuna/credentials.json)',
      );
    }

    try {
      const baseUrl = await this.launchTunnel();
      if (!baseUrl) {
        this.logger.warn(
          'Dev Telegram webhook tunnel reported no URL — falling back to TELEGRAM_WEBHOOK_BASE_URL',
        );
        this.cachedBaseUrl = null;
        return null;
      }

      this.cachedBaseUrl = baseUrl;
      this.logger.log(`Dev Telegram webhook tunnel URL: ${baseUrl}`);
      return baseUrl;
    } catch (err: unknown) {
      this.logger.error(
        `Dev Telegram webhook tunnel failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      this.cachedBaseUrl = null;
      return null;
    }
  }

  protected async launchTunnel(): Promise<string | null> {
    const waitMs = this.resolveUrlWaitMs();

    const { spawn } = await import('node:child_process');

    return await new Promise<string | null>((resolve) => {
      // Позволяем туннелю ходить на отдельный порт, независимый от PORT сервера:
      // DEV_TUNNEL_PORT > PORT > 4200.
      const port = process.env.DEV_TUNNEL_PORT?.trim() || '4200';
      const child = spawn('tuna', ['http', port], {
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let settled = false;

      const finish = (baseUrl: string | null): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        // Keep draining both pipes silently: the tunnel process lives on, and
        // leaving its output unread would spam (or break) the backend log.
        child.stdout?.removeAllListeners('data');
        child.stderr?.removeAllListeners('data');
        child.stdout?.resume();
        child.stderr?.resume();
        resolve(baseUrl);
      };

      const timer = setTimeout(() => {
        this.logger.warn(
          `tuna http did not report a public URL within ${waitMs}ms (upstream port ${port})`,
        );
        finish(null);
      }, waitMs);

      // `tuna` prints its whole banner — the public URL included — to stderr,
      // so both streams are logged and scanned.
      const onData =
        (stream: 'stdout' | 'stderr') =>
        (chunk: Buffer): void => {
          const text = chunk.toString('utf8').trim();
          if (!text) return;
          this.logger.log(`tuna http ${stream}: ${text}`);
          if (settled) return;

          const baseUrl = this.extractTunnelUrl(text);
          if (baseUrl) {
            this.logger.log(
              `Tunnel URL obtained from tuna ${stream}: ${baseUrl}`,
            );
            finish(baseUrl);
          }
        };

      child.stdout?.on('data', onData('stdout'));
      child.stderr?.on('data', onData('stderr'));

      child.on('error', (err: Error) => {
        this.logger.warn(`tuna http process error: ${err.message}`);
        finish(null);
      });

      child.on('exit', (code: number | null) => {
        if (!settled) {
          this.logger.warn(
            `tuna http exited (code ${String(code)}) without reporting a URL`,
          );
        }
        finish(null);
      });

      // The tunnel must outlive this promise — the backend never waits on it.
      child.unref();
    });
  }

  /** Optional override of the URL wait window, in milliseconds. */
  private resolveUrlWaitMs(): number {
    const raw = process.env.TELEGRAM_WEBHOOK_DEV_TUNNEL_TIMEOUT_MS;
    const parsed = raw ? Number(raw) : Number.NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_URL_WAIT_MS;
  }

  /**
   * Pulls the public tunnel base out of a `tuna` line. Error lines are
   * ignored: they quote the failing `https://api.tuna.am/...` endpoint, which
   * would otherwise be mistaken for the tunnel address.
   */
  private extractTunnelUrl(text: string): string | null {
    if (/level=error/i.test(text)) {
      return null;
    }

    const tunnelHost = text.match(TUNA_TUNNEL_URL_PATTERN);
    if (tunnelHost) {
      return tunnelHost[0];
    }

    return TUNA_URL_HINT_PATTERN.test(text)
      ? (text.match(TUNA_ANY_URL_PATTERN)?.[0] ?? null)
      : null;
  }
}
