import { Injectable, Logger } from '@nestjs/common';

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

    if (!process.env.TUNA_API_KEY) {
      this.logger.warn(
        'TUNA_API_KEY is not set in dev mode — Telegram webhook tunnel will not be started',
      );
      this.cachedBaseUrl = null;
      return null;
    }

    try {
      const baseUrl = await this.launchTunnel();
      if (!baseUrl) {
        this.cachedBaseUrl = null;
        return null;
      }

      this.cachedBaseUrl = baseUrl;
      this.logger.log(`Dev Telegram webhook tunnel started at ${baseUrl}`);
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
    const port = process.env.PORT ?? '3000';

    const { spawn } = await import('node:child_process');

    return await new Promise<string | null>((resolve) => {
      const child = spawn('tuna', ['http', port], {
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let resolved = false;

      child.stdout.on('data', (chunk: Buffer) => {
        if (resolved) return;
        const text = chunk.toString('utf8');
        const match = text.match(/https:\/\/[^\s]+/);
        if (match) {
          resolved = true;
          resolve(match[0]);
        }
      });

      child.stderr.on('data', (chunk: Buffer) => {
        if (resolved) return;
        const text = chunk.toString('utf8');
        this.logger.warn(`tuna http stderr: ${text.trim()}`);
      });

      child.on('error', () => {
        if (resolved) return;
        resolved = true;
        resolve(null);
      });

      child.on('exit', () => {
        if (resolved) return;
        resolved = true;
        resolve(null);
      });
    });
  }
}
