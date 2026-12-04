import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DevTelegramWebhookTunnelService } from './dev-telegram-webhook-tunnel.service.js';

describe('DevTelegramWebhookTunnelService', () => {
  let service: DevTelegramWebhookTunnelService;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.APP_ENV;
    delete process.env.TELEGRAM_WEBHOOK_DEV_TUNNEL_ENABLED;
    delete process.env.TUNA_API_KEY;
    service = new DevTelegramWebhookTunnelService();
  });

  it('returns null when not in development APP_ENV', async () => {
    process.env.APP_ENV = 'production';
    process.env.TELEGRAM_WEBHOOK_DEV_TUNNEL_ENABLED = 'true';
    process.env.TUNA_API_KEY = 'dummy';

    const launchSpy = vi.spyOn(
      service as unknown as { launchTunnel: () => Promise<string | null> },
      'launchTunnel',
    ).mockResolvedValue('https://tuna.example');

    const result = await service.ensureTunnelStarted();

    expect(result).toBeNull();
    expect(launchSpy).not.toHaveBeenCalled();
  });

  it('returns null when dev tunnel flag is not true', async () => {
    process.env.APP_ENV = 'development';
    process.env.TELEGRAM_WEBHOOK_DEV_TUNNEL_ENABLED = 'false';
    process.env.TUNA_API_KEY = 'dummy';

    const launchSpy = vi.spyOn(
      service as unknown as { launchTunnel: () => Promise<string | null> },
      'launchTunnel',
    ).mockResolvedValue('https://tuna.example');

    const result = await service.ensureTunnelStarted();

    expect(result).toBeNull();
    expect(launchSpy).not.toHaveBeenCalled();
  });

  it('returns null when TUNA_API_KEY is missing', async () => {
    process.env.APP_ENV = 'development';
    process.env.TELEGRAM_WEBHOOK_DEV_TUNNEL_ENABLED = 'true';

    const launchSpy = vi.spyOn(
      service as unknown as { launchTunnel: () => Promise<string | null> },
      'launchTunnel',
    ).mockResolvedValue('https://tuna.example');

    const result = await service.ensureTunnelStarted();

    expect(result).toBeNull();
    expect(launchSpy).not.toHaveBeenCalled();
  });

  it('starts tunnel once and caches successful URL', async () => {
    process.env.APP_ENV = 'development';
    process.env.TELEGRAM_WEBHOOK_DEV_TUNNEL_ENABLED = 'true';
    process.env.TUNA_API_KEY = 'dummy';

    const launchSpy = vi.spyOn(
      service as unknown as { launchTunnel: () => Promise<string | null> },
      'launchTunnel',
    ).mockResolvedValue('https://tuna.example');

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

    const launchSpy = vi.spyOn(
      service as unknown as { launchTunnel: () => Promise<string | null> },
      'launchTunnel',
    ).mockRejectedValue(new Error('tuna unreachable'));

    const first = await service.ensureTunnelStarted();
    const second = await service.ensureTunnelStarted();

    expect(first).toBeNull();
    expect(second).toBeNull();
    expect(launchSpy).toHaveBeenCalledTimes(1);
  });
});
