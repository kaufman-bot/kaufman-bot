import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DevTunnelService } from './dev-tunnel.service.js';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));

const mockedSpawn = vi.mocked(spawn);

type FakeStream = EventEmitter & { resume: ReturnType<typeof vi.fn> };

/** Minimal stand-in for ChildProcessWithoutNullStreams. */
class FakeTunaProcess {
  readonly stdout: FakeStream = Object.assign(new EventEmitter(), {
    resume: vi.fn(),
  });

  readonly stderr: FakeStream = Object.assign(new EventEmitter(), {
    resume: vi.fn(),
  });

  readonly kill = vi.fn();
  readonly emitter = new EventEmitter();

  on(event: string, listener: (...args: unknown[]) => void): this {
    this.emitter.on(event, listener);
    return this;
  }

  emitLine(stream: 'stdout' | 'stderr', line: string): void {
    const target = stream === 'stdout' ? this.stdout : this.stderr;
    target.emit('data', Buffer.from(`${line}\n`));
  }

  emitExit(code: number | null, signal: string | null): void {
    this.emitter.emit('exit', code, signal);
  }
}

const TUNA_BANNER = [
  'time="15:52:57" level=info msg="Welcome to Tuna"',
  'time="15:52:59" level=info msg="Traffic Inspector: http://127.0.0.1:4040"',
];

const FORWARDING_LINE =
  'time="15:53:00" level=info msg="Forwarding https://6iieqz-54-37-198-215.a.2na.am -> 127.0.0.1:4200"';

describe('DevTunnelService', () => {
  let envBackup: NodeJS.ProcessEnv;
  let child: FakeTunaProcess;
  let service: DevTunnelService;
  let log: ReturnType<typeof vi.spyOn>;
  let warn: ReturnType<typeof vi.spyOn>;

  const attachAndStart = async (): Promise<DevTunnelService> => {
    const promise = service.getBaseUrl();
    await vi.waitFor(() => {
      expect(child.stderr.listenerCount('data')).toBe(1);
    });
    for (const line of TUNA_BANNER) {
      child.emitLine('stderr', line);
    }
    child.emitLine('stderr', FORWARDING_LINE);
    await promise;
    return service;
  };

  beforeEach(() => {
    envBackup = { ...process.env };
    vi.clearAllMocks();
    process.env.NODE_ENV = 'development';
    delete process.env.TELEGRAM_WEBHOOK_BASE_URL;
    delete process.env.DEV_TUNNEL_PORT;

    child = new FakeTunaProcess();
    mockedSpawn.mockReturnValue(child as never);

    service = new DevTunnelService();
    log = vi.spyOn(service['logger'], 'log').mockImplementation(() => {});
    warn = vi.spyOn(service['logger'], 'warn').mockImplementation(() => {});
    vi.spyOn(service['logger'], 'debug').mockImplementation(() => {});
  });

  afterEach(() => {
    process.env = envBackup;
    vi.restoreAllMocks();
  });

  describe('dev tunnel start', () => {
    it('reads the public URL from tuna stderr and logs how to reach the app', async () => {
      await attachAndStart();

      expect(mockedSpawn).toHaveBeenCalledWith(
        'tuna',
        ['http', '4200'],
        expect.objectContaining({}),
      );
      expect(log.mock.calls.map((call: unknown[]) => String(call[0]))).toEqual(
        expect.arrayContaining([
          'Dev tunnel started at https://6iieqz-54-37-198-215.a.2na.am',
          'Public base URL: https://6iieqz-54-37-198-215.a.2na.am [dev tunnel (tuna http 4200)]',
          'Dev tunnel forwards: https://6iieqz-54-37-198-215.a.2na.am -> http://127.0.0.1:4200',
        ]),
      );
      expect(
        log.mock.calls.some((call: unknown[]) =>
          String(call[0]).includes(
            'https://6iieqz-54-37-198-215.a.2na.am/api/telegram/webhook/<botId>',
          ),
        ),
      ).toBe(true);
    });

    it('resolves the tunnel URL for the caller', async () => {
      const promise = service.getBaseUrl();
      await vi.waitFor(() => {
        expect(child.stderr.listenerCount('data')).toBe(1);
      });
      child.emitLine('stderr', FORWARDING_LINE);

      await expect(promise).resolves.toBe(
        'https://6iieqz-54-37-198-215.a.2na.am',
      );
    });

    it('ignores https URLs on tuna error lines', async () => {
      const promise = service.getBaseUrl();
      await vi.waitFor(() => {
        expect(child.stderr.listenerCount('data')).toBe(1);
      });
      child.emitLine(
        'stderr',
        'time="15:52:58" level=error msg="POST https://api.tuna.am/v1/internal/cli/login/token request failed"',
      );
      child.emitLine('stderr', FORWARDING_LINE);

      await expect(promise).resolves.toBe(
        'https://6iieqz-54-37-198-215.a.2na.am',
      );
      expect(child.kill).not.toHaveBeenCalled();
    });

    it('reports the URL once even though getBaseUrl() is called per bot', async () => {
      await attachAndStart();

      log.mockClear();
      await service.getBaseUrl();
      await service.getBaseUrl();

      expect(
        log.mock.calls.filter((call: unknown[]) =>
          String(call[0]).startsWith('Public base URL:'),
        ),
      ).toHaveLength(0);
    });

    it('uses DEV_TUNNEL_PORT as the tuna target and logs it', async () => {
      process.env.DEV_TUNNEL_PORT = '4310';
      await attachAndStart();

      expect(mockedSpawn).toHaveBeenCalledWith(
        'tuna',
        ['http', '4310'],
        expect.anything(),
      );
      expect(
        log.mock.calls.some((call: unknown[]) =>
          String(call[0]).includes('-> http://127.0.0.1:4310'),
        ),
      ).toBe(true);
    });

    it('keeps draining tuna output after the URL was found', async () => {
      await attachAndStart();

      expect(child.stdout.resume).toHaveBeenCalled();
      expect(child.stderr.resume).toHaveBeenCalled();
    });
  });

  describe('failure modes', () => {
    it('skips the tunnel when tuna reports a URL outside its own domains', async () => {
      const promise = service.getBaseUrl();
      await vi.waitFor(() => {
        expect(child.stderr.listenerCount('data')).toBe(1);
      });
      child.emitLine(
        'stderr',
        'time="15:53:00" level=info msg="Forwarding https://elsewhere.example -> 127.0.0.1:4200"',
      );

      await expect(promise).resolves.toBeNull();
      expect(child.kill).toHaveBeenCalled();
      expect(
        warn.mock.calls.some((call: unknown[]) =>
          String(call[0]).includes('unexpected URL'),
        ),
      ).toBe(true);
    });

    it('logs that a granted address stopped working when tuna dies on its own', async () => {
      await attachAndStart();
      warn.mockClear();

      child.emitExit(null, 'SIGKILL');

      expect(
        warn.mock.calls.some(
          (call: unknown[]) =>
            String(call[0]).includes('6iieqz-54-37-198-215.a.2na.am') &&
            String(call[0]).includes('no longer reachable'),
        ),
      ).toBe(true);
    });
  });

  describe('explicit TELEGRAM_WEBHOOK_BASE_URL', () => {
    it('logs the effective address and never spawns tuna', async () => {
      process.env.TELEGRAM_WEBHOOK_BASE_URL = 'https://manual.example.test';

      await expect(service.getBaseUrl()).resolves.toBe(
        'https://manual.example.test',
      );

      expect(mockedSpawn).not.toHaveBeenCalled();
      expect(log.mock.calls.map((call: unknown[]) => String(call[0]))).toEqual(
        expect.arrayContaining([
          'Public base URL: https://manual.example.test [TELEGRAM_WEBHOOK_BASE_URL (dev tunnel is not started)]',
          'Telegram webhook URL: https://manual.example.test/api/telegram/webhook/<botId>',
        ]),
      );
    });
  });

  describe('non-dev environment', () => {
    it('returns null without spawning tuna', async () => {
      process.env.NODE_ENV = 'production';

      await expect(service.getBaseUrl()).resolves.toBeNull();

      expect(mockedSpawn).not.toHaveBeenCalled();
      expect(log).not.toHaveBeenCalled();
    });
  });
});
