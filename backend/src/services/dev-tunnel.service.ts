import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { spawn } from 'node:child_process';

/** Host suffixes the tuna CLI hands out for public tunnel URLs. */
const TUNNEL_HOST_SUFFIXES = ['.tuna.am', '.2na.am'];

/** tuna API/management hosts that share the suffix above but are not tunnels. */
const TUNNEL_HOST_BLOCKLIST = ['tuna.am', 'api.tuna.am', 'www.tuna.am'];

const STARTUP_TIMEOUT_MS = 15000;

@Injectable()
export class DevTunnelService implements OnModuleDestroy {
  private readonly logger = new Logger(DevTunnelService.name);

  private tunnelProcess: ChildProcessWithoutNullStreams | null = null;

  private baseUrl: string | null = null;

  private startPromise: Promise<string | null> | null = null;

  /** Guards against repeating the "how to reach me" block on every lookup. */
  private readonly reported = new Set<string>();

  async getBaseUrl(): Promise<string | null> {
    const explicit = process.env.TELEGRAM_WEBHOOK_BASE_URL;
    if (explicit) {
      this.reportAccess({
        base: explicit,
        source: 'TELEGRAM_WEBHOOK_BASE_URL (dev tunnel is not started)',
      });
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

  /**
   * Tell the developer which public address the app is reachable at. Logged once
   * per (source, base) pair because `getBaseUrl()` is called per webhook sync.
   */
  private reportAccess({
    base,
    source,
    port,
  }: {
    base: string;
    source: string;
    port?: string;
  }): void {
    const key = `${source}|${base}|${port ?? ''}`;
    if (this.reported.has(key)) {
      return;
    }
    this.reported.add(key);

    this.logger.log(`Public base URL: ${base} [${source}]`);
    if (port) {
      this.logger.log(
        `Dev tunnel forwards: ${base} -> http://127.0.0.1:${port}`,
      );
    }
    this.logger.log(
      `Telegram webhook URL: ${base}/api/telegram/webhook/<botId>` +
        (port
          ? ` (tunnel target port ${port}, backend itself listens on ${process.env.PORT ?? '3000'})`
          : ''),
    );
  }

  private async startTunnel(): Promise<string | null> {
    const port = this.resolvePort();

    let resolved = false;
    let buffer = '';

    this.logger.log(
      `Starting dev tunnel: tuna http ${port} (DEV_TUNNEL_PORT=${port})`,
    );

    try {
      const child = spawn('tuna', ['http', port], {
        env: { ...process.env },
      });

      this.tunnelProcess = child;

      const timeoutMs = STARTUP_TIMEOUT_MS;

      return await new Promise<string | null>((resolve) => {
        let timeout: NodeJS.Timeout | null = null;
        let grantedUrl: string | null = null;

        const stopWaiting = (): void => {
          if (timeout) {
            clearTimeout(timeout);
            timeout = null;
          }
        };

        timeout = setTimeout(() => {
          if (resolved) {
            return;
          }
          resolved = true;
          this.logger.warn(
            `Dev tunnel did not become ready within ${timeoutMs}ms; skipping dev tunnel`,
          );
          this.stopTunnel();
          resolve(null);
        }, timeoutMs);

        child.on('error', (err) => {
          if (resolved) {
            return;
          }
          resolved = true;
          stopWaiting();
          this.logger.warn(
            `Dev tunnel failed to start: ${err instanceof Error ? err.message : String(err)}`,
          );
          this.stopTunnel();
          resolve(null);
        });

        // tuna prints its whole banner to stderr (stdout stays empty), so both
        // streams are scanned line by line.
        const handleChunk = (chunk: Buffer): void => {
          buffer += chunk.toString('utf8');
          const parts = buffer.split(/\r?\n/);
          buffer = parts.pop() ?? '';
          const lines = parts.filter((line) => line.trim().length > 0);

          for (const line of lines) {
            this.logTunnelLine(line);
          }
          if (resolved || lines.length === 0) {
            return;
          }

          const { valid, rejected } = this.extractTunnelUrls(lines);
          const candidate = valid[0] ?? null;
          if (!candidate) {
            if (rejected.length > 0) {
              resolved = true;
              stopWaiting();
              this.logger.warn(
                `Dev tunnel returned an unexpected URL "${rejected.join(', ')}" (expected host ${TUNNEL_HOST_SUFFIXES.join(' or ')}); skipping dev tunnel`,
              );
              this.stopTunnel();
              child.stdout.resume();
              child.stderr.resume();
              resolve(null);
            }
            return;
          }

          resolved = true;
          grantedUrl = candidate;
          stopWaiting();
          this.logger.log(`Dev tunnel started at ${candidate}`);
          this.reportAccess({
            base: candidate,
            source: `dev tunnel (tuna http ${port})`,
            port,
          });
          // Keep draining the child streams, otherwise tuna hits EPIPE on its
          // remaining banner output.
          child.stdout.resume();
          child.stderr.resume();
          resolve(candidate);
        };

        child.stdout.on('data', handleChunk);
        child.stderr.on('data', handleChunk);

        child.on('exit', (code, signal) => {
          const stoppedByUs = this.tunnelProcess !== child;
          this.tunnelProcess = null;

          if (resolved) {
            if (grantedUrl && !stoppedByUs) {
              this.logger.warn(
                `Dev tunnel process exited (code ${String(code)}, signal ${String(signal)}); ${grantedUrl} is no longer reachable`,
              );
            }
            return;
          }

          resolved = true;
          stopWaiting();

          // The URL may arrive on a last line without a trailing newline.
          if (buffer.trim()) {
            this.logTunnelLine(buffer);
            const candidate = this.extractTunnelUrls([buffer]).valid[0] ?? null;
            buffer = '';
            if (candidate) {
              grantedUrl = candidate;
              this.logger.log(`Dev tunnel started at ${candidate}`);
              this.reportAccess({
                base: candidate,
                source: `dev tunnel (tuna http ${port})`,
                port,
              });
              resolve(candidate);
              return;
            }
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
      } catch {}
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

  /**
   * Echo tuna's own banner lines so the developer can see what the CLI reported.
   * Error/warn lines keep the warn level, informational noise goes to debug.
   */
  private logTunnelLine(line: string): void {
    const message = line.replace(/^time="[^"]*"\s*/, '').trim();
    if (!message) {
      return;
    }
    if (/level=(error|fatal)/i.test(line)) {
      this.logger.warn(`Dev tunnel stderr: ${message}`);
      return;
    }
    if (/level=warn/i.test(line)) {
      this.logger.warn(`Dev tunnel stderr: ${message}`);
      return;
    }
    this.logger.debug(`Dev tunnel: ${message}`);
  }

  /**
   * Split tuna output lines into tunnel URLs we accept and https URLs that fail
   * validation. Error lines are skipped entirely: tuna logs failing API calls
   * with URLs such as `https://api.tuna.am/...` that look like tunnel hosts.
   */
  private extractTunnelUrls(lines: string[]): {
    valid: string[];
    rejected: string[];
  } {
    const valid: string[] = [];
    const rejected: string[] = [];

    for (const line of lines) {
      if (/level=(error|warn|fatal)/i.test(line)) {
        continue;
      }
      for (const raw of line.match(/https:\/\/[^\s"']+/g) ?? []) {
        const candidate = raw.replace(/["',;)\]]+$/, '');
        if (this.isValidTunnelUrl(candidate)) {
          valid.push(candidate);
        } else {
          rejected.push(candidate);
        }
      }
    }

    return { valid, rejected };
  }

  private isValidTunnelUrl(url: string): boolean {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:') {
        return false;
      }
      const host = parsed.hostname.toLowerCase();
      if (TUNNEL_HOST_BLOCKLIST.includes(host)) {
        return false;
      }
      return TUNNEL_HOST_SUFFIXES.some(
        (suffix) => host.endsWith(suffix) && host.length > suffix.length,
      );
    } catch {
      return false;
    }
  }
}
