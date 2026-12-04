import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { spawn } from 'node:child_process';

@Injectable()
export class DevTunnelService implements OnModuleDestroy {
  private readonly logger = new Logger(DevTunnelService.name);

  private tunnelProcess: ChildProcessWithoutNullStreams | null = null;

  private baseUrl: string | null = null;

  private startPromise: Promise<string | null> | null = null;

  async getBaseUrl(): Promise<string | null> {
    const explicit = process.env.TELEGRAM_WEBHOOK_BASE_URL;
    if (explicit) {
      return explicit;
    }

    if (process.env.NODE_ENV !== 'development') {
      return null;
    }

    if (this.baseUrl) {
      return this.baseUrl;
    }

    if (this.startPromise) {
      return this.startPromise;
    }

    this.startPromise = this.startTunnel();
    try {
      const url = await this.startPromise;
      this.baseUrl = url;
      return url;
    } finally {
      this.startPromise = null;
    }
  }

  onModuleDestroy(): void {
    this.stopTunnel();
  }

  private async startTunnel(): Promise<string | null> {
    const port = this.resolvePort();

    let resolved = false;
    let buffer = '';

    try {
      const child = spawn('tuna', ['http', port], {
        env: { ...process.env },
      });

      this.tunnelProcess = child;

      const timeoutMs = 15000;
      let timeout: NodeJS.Timeout | null = setTimeout(() => {
        if (resolved) {
          return;
        }
        resolved = true;
        this.logger.warn(
          `Dev tunnel did not become ready within ${timeoutMs}ms; skipping dev tunnel`,
        );
        this.stopTunnel();
      }, timeoutMs);

      return await new Promise<string | null>((resolve) => {
        child.on('error', (err) => {
          if (resolved) {
            return;
          }
          resolved = true;
          if (timeout) {
            clearTimeout(timeout);
            timeout = null;
          }
          this.logger.warn(
            `Dev tunnel failed to start: ${err instanceof Error ? err.message : String(err)}`,
          );
          this.stopTunnel();
          resolve(null);
        });

        child.stdout.on('data', (chunk: Buffer) => {
          if (resolved) {
            return;
          }
          buffer += chunk.toString('utf8');
          const match = buffer.match(/https:\/\/[\S]+/);
          if (!match) {
            return;
          }
          const candidate = match[0].trim();
          if (!this.isValidTunnelUrl(candidate)) {
            resolved = true;
            if (timeout) {
              clearTimeout(timeout);
              timeout = null;
            }
            this.logger.warn(
              `Dev tunnel returned an invalid URL "${candidate}"; skipping dev tunnel`,
            );
            this.stopTunnel();
            resolve(null);
            return;
          }
          resolved = true;
          if (timeout) {
            clearTimeout(timeout);
            timeout = null;
          }
          this.logger.log(`Dev tunnel started at ${candidate}`);
          resolve(candidate);
        });

        child.stderr.on('data', (chunk: Buffer) => {
          const message = chunk.toString('utf8').trim();
          if (!message) {
            return;
          }
          this.logger.warn(`Dev tunnel stderr: ${message}`);
        });

        child.on('exit', (code, signal) => {
          this.tunnelProcess = null;
          if (resolved) {
            return;
          }
          resolved = true;
          if (timeout) {
            clearTimeout(timeout);
            timeout = null;
          }
          if (code !== null && code !== 0) {
            this.logger.warn(
              `Dev tunnel exited with code ${code}; skipping dev tunnel`,
            );
          } else {
            this.logger.warn(
              `Dev tunnel exited before URL was obtained (signal ${String(signal)}); skipping dev tunnel`,
            );
          }
          resolve(null);
        });
      });
    } catch (err) {
      if (!resolved) {
        this.logger.warn(
          `Dev tunnel failed to spawn: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      this.stopTunnel();
      return null;
    }
  }

  private stopTunnel(): void {
    if (this.tunnelProcess) {
      try {
        this.tunnelProcess.kill();
      } catch {
      }
      this.tunnelProcess = null;
    }
    this.baseUrl = null;
  }

  private resolvePort(): string {
    const raw = process.env.DEV_TUNNEL_PORT;
    if (!raw) {
      return '4200';
    }
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 65535) {
      this.logger.warn(
        `DEV_TUNNEL_PORT="${raw}" is invalid; falling back to 4200`,
      );
      return '4200';
    }
    return String(parsed);
  }

  private isValidTunnelUrl(url: string): boolean {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:') {
        return false;
      }
      const host = parsed.hostname.toLowerCase();
      if (
        !host.endsWith('.tuna.am') &&
        !host.endsWith('.2na.am')
      ) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }
}
