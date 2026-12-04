import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DevTelegramWebhookTunnelService } from './dev-telegram-webhook-tunnel.service.js';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));

/** Minimal `ChildProcess` stand-in: piped stdout/stderr plus lifecycle events. */
function makeFakeChild() {
  const child: any = new EventEmitter();
  child.stdout = Object.assign(new EventEmitter(), { resume: vi.fn() });
  child.stderr = Object.assign(new EventEmitter(), { resume: vi.fn() });
  child.unref = vi.fn();
  vi.mocked(spawn).mockReturnValue(child);
  return child;
}

/** Replaces the service logger so emitted log lines can be asserted. */
function mockLogger(service: DevTelegramWebhookTunnelService) {
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  (service as unknown as { logger: unknown }).logger = logger;
  return logger;
}

/**
 * `launchTunnel` imports child_process asynchronously, so the stream listeners
 * are attached a tick later — output emitted before that is dropped.
 */
async function waitUntilPiped(child: any): Promise<void> {
  await vi.waitFor(() => {
    expect(child.stderr.listenerCount('data')).toBe(1);
  });
}

describe('DevTelegramWebhookTunnelService', () => {
  let service: DevTelegramWebhookTunnelService;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.APP_ENV;
    delete process.env.TELEGRAM_WEBHOOK_DEV_TUNNEL_ENABLED;
    delete process.env.TUNA_API_KEY;
    delete process.env.TELEGRAM_WEBHOOK_DEV_TUNNEL_TIMEOUT_MS;
    service = new DevTelegramWebhookTunnelService();
  });

  describe('launchTunnel', () => {
    it('extracts the tunnel URL from tuna stderr and logs it', async () => {
      const child = makeFakeChild();
      const logger = mockLogger(service);

      const call = (service as any).launchTunnel() as Promise<string | null>;
      await waitUntilPiped(child);
      child.stderr.emit(
        'data',
        Buffer.from(
          'time="11:08:57" level=info msg="Public URL: https://abc.ru.tuna.am"\n',
        ),
      );

      await expect(call).resolves.toBe('https://abc.ru.tuna.am');
      expect(spawn).toHaveBeenCalledWith(
        'tuna',
        expect.arrayContaining(['http']),
        expect.anything(),
      );
      expect(logger.log).toHaveBeenCalledWith(
        expect.stringContaining('Tunnel URL obtained from tuna stderr'),
      );
      expect(logger.log).toHaveBeenCalledWith(
        expect.stringContaining('https://abc.ru.tuna.am'),
      );
      expect(child.unref).toHaveBeenCalled();
    });

    it('also accepts the URL on stdout and keeps it out of quotes', async () => {
      const child = makeFakeChild();

      const call = (service as any).launchTunnel() as Promise<string | null>;
      await waitUntilPiped(child);
      child.stdout.emit(
        'data',
        Buffer.from('forwarding https://xyz.2na.am" to local port\n'),
      );

      await expect(call).resolves.toBe('https://xyz.2na.am');
    });

    it('stops logging tuna output after the URL was captured', async () => {
      const child = makeFakeChild();
      const logger = mockLogger(service);

      const call = (service as any).launchTunnel() as Promise<string | null>;
      await waitUntilPiped(child);
      child.stderr.emit(
        'data',
        Buffer.from('Public URL: https://abc.ru.tuna.am\n'),
      );
      await call;

      logger.log.mockClear();
      child.stderr.emit(
        'data',
        Buffer.from('time="11:09:00" level=info msg="GET /api/v1/health\n'),
      );

      expect(logger.log).not.toHaveBeenCalled();
    });

    it('ignores api.tuna.am URLs from tuna error lines', async () => {
      const child = makeFakeChild();

      const call = (service as any).launchTunnel() as Promise<string | null>;
      await waitUntilPiped(child);
      child.stderr.emit(
        'data',
        Buffer.from(
          'time="11:08:55" level=error msg="POST https://api.tuna.am/v1/internal/cli/login/token request failed"\n',
        ),
      );

      // The error line quotes an api.tuna.am URL — it must not be taken as the
      // tunnel address, so the promise stays pending until tuna really reports.
      const raced = await Promise.race([
        call.then((value) => ({ settled: true, value })),
        new Promise((resolve) =>
          setTimeout(() => resolve({ settled: false }), 50),
        ),
      ]);
      expect(raced).toEqual({ settled: false });

      child.emit('exit', 0);
      await expect(call).resolves.toBeNull();
    });

    it('resolves null and warns when tuna exits without a URL', async () => {
      const child = makeFakeChild();
      const logger = mockLogger(service);

      const call = (service as any).launchTunnel() as Promise<string | null>;
      await waitUntilPiped(child);
      child.emit('exit', 1);

      await expect(call).resolves.toBeNull();
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('without reporting a URL'),
      );
    });

    it('resolves null when tuna never reports a URL', async () => {
      process.env.TELEGRAM_WEBHOOK_DEV_TUNNEL_TIMEOUT_MS = '20';
      makeFakeChild();
      const logger = mockLogger(service);

      const call = (service as any).launchTunnel() as Promise<string | null>;

      await expect(call).resolves.toBeNull();
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('did not report a public URL'),
      );
    });
  });

  it('returns null when not in development APP_ENV', async () => {
    process.env.APP_ENV = 'production';
    process.env.TELEGRAM_WEBHOOK_DEV_TUNNEL_ENABLED = 'true';
    process.env.TUNA_API_KEY = 'dummy';

    const launchSpy = vi
      .spyOn(
        service as unknown as { launchTunnel: () => Promise<string | null> },
        'launchTunnel',
      )
      .mockResolvedValue('https://tuna.example');

    const result = await service.ensureTunnelStarted();

    expect(result).toBeNull();
    expect(launchSpy).not.toHaveBeenCalled();
  });

  it('returns null when dev tunnel flag is not true', async () => {
    process.env.APP_ENV = 'development';
    process.env.TELEGRAM_WEBHOOK_DEV_TUNNEL_ENABLED = 'false';
    process.env.TUNA_API_KEY = 'dummy';

    const launchSpy = vi
      .spyOn(
        service as unknown as { launchTunnel: () => Promise<string | null> },
        'launchTunnel',
      )
      .mockResolvedValue('https://tuna.example');

    const result = await service.ensureTunnelStarted();

    expect(result).toBeNull();
    expect(launchSpy).not.toHaveBeenCalled();
  });

  it('starts the tunnel without TUNA_API_KEY (relies on the local tuna session)', async () => {
    process.env.APP_ENV = 'development';
    process.env.TELEGRAM_WEBHOOK_DEV_TUNNEL_ENABLED = 'true';
    delete process.env.TUNA_API_KEY;

    const launchSpy = vi
      .spyOn(
        service as unknown as { launchTunnel: () => Promise<string | null> },
        'launchTunnel',
      )
      .mockResolvedValue('https://tuna.example');

    const result = await service.ensureTunnelStarted();

    expect(result).toBe('https://tuna.example');
    expect(launchSpy).toHaveBeenCalledTimes(1);
  });

  it('starts tunnel once and caches successful URL', async () => {
    process.env.APP_ENV = 'development';
    process.env.TELEGRAM_WEBHOOK_DEV_TUNNEL_ENABLED = 'true';
    process.env.TUNA_API_KEY = 'dummy';

    const launchSpy = vi
      .spyOn(
        service as unknown as { launchTunnel: () => Promise<string | null> },
        'launchTunnel',
      )
      .mockResolvedValue('https://tuna.example');

    const first = await service.ensureTunnelStarted();
    const second = await service.ensureTunnelStarted();

    expect(first).toBe('https://tuna.example');
    expect(second).toBe('https://tuna.example');
    expect(launchSpy).toHaveBeenCalledTimes(1);
  });

  it('caches null when tunnel fails', async () => {
    process.env.APP_ENV = 'development';
    process.env.TELEGRAM_WEBHOOK_DEV_TUNNEL_ENABLED = 'true';
    process.env.TUNA_API_KEY = 'dummy';

    const launchSpy = vi
      .spyOn(
        service as unknown as { launchTunnel: () => Promise<string | null> },
        'launchTunnel',
      )
      .mockRejectedValue(new Error('tuna unreachable'));

    const first = await service.ensureTunnelStarted();
    const second = await service.ensureTunnelStarted();

    expect(first).toBeNull();
    expect(second).toBeNull();
    expect(launchSpy).toHaveBeenCalledTimes(1);
  });
});
