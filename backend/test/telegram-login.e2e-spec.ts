import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { createHashFromString } from '../src/utils/createHashFromString.js';
import type {
  AuthProfileDto,
  TelegramBotDto,
  TelegramLoginConfigDto,
  TelegramLoginSessionCreatedDto,
  TelegramLoginSessionStatusDto,
} from './generated/client/types.gen.js';
import { ActivityHelper } from './utils/activity-helper.js';
import { messageOf } from './utils/api-result.js';

/**
 * E2E over the Telegram login flow against the running backend:
 *   - public `GET /api/v1/auth/telegram`;
 *   - `POST /api/v1/auth/telegram/sessions` + status polling;
 *   - `/start <hash>` confirmation via the public webhook using the secret
 *     of a test-spawned AUTH bot read (read-only) through Prisma;
 *   - one-time CONFIRMED apiKey, CONSUMED on repeat, working USER key;
 *   - cleanup of login-created users through `admin.removeAccountAsAdmin`.
 *
 * The seeded admin is used only for register / promote / teardown. Every bot
 * belongs to a test-spawned ADMIN (`adminA`).
 */
describe('Telegram login (e2e, running backend)', () => {
  /** Seeded ADMIN — only for register / promote / remove. */
  const admin = new ActivityHelper();
  /** Test-owned ADMIN — owns the login bot. */
  const adminA = new ActivityHelper();
  /** Anonymous client for the public login endpoints. */
  const anon = new ActivityHelper();

  const createdAdminUsers: string[] = [];
  const createdLoginUsers: string[] = [];

  let botId: string;
  let botUsername: string;
  let webhookSecret: string;
  let prisma: PrismaClient;

  const telegramUserId = 800_000_000 + parseInt(admin.randomSha7, 16);
  const chatId = telegramUserId;
  let updateId = 1;

  async function spawnAdmin(tag: string): Promise<string> {
    const reg = await admin.registerAccount(
      `test_${admin.randomSha7}_${tag}@example.com`,
    );
    createdAdminUsers.push(reg.user.id);
    await admin.sdk.adminUsersControllerUpdateV1({
      path: { id: reg.user.id },
      body: { role: 'ADMIN' },
    });
    return reg.apiKey.key;
  }

  function startUpdate(hash: string) {
    return {
      update_id: updateId++,
      message: {
        message_id: updateId,
        date: Math.floor(Date.now() / 1000),
        chat: { id: chatId, type: 'private' },
        from: { id: telegramUserId, is_bot: false, first_name: 'E2E' },
        text: `/start ${hash}`,
      },
    };
  }

  async function postWebhook(
    body: Record<string, unknown>,
    secret?: string,
  ): Promise<Response> {
    return fetch(`${adminA.baseUrl}/api/telegram/webhook/${botId}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(secret ? { 'x-telegram-bot-api-secret-token': secret } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  async function createSession(): Promise<TelegramLoginSessionCreatedDto> {
    const result = await anon.sdk.telegramLoginControllerCreateSessionV1();
    expect(result.response?.status).toBe(201);
    return result.data as TelegramLoginSessionCreatedDto;
  }

  async function pollStatus(
    hash: string,
  ): Promise<TelegramLoginSessionStatusDto> {
    const result = await anon.sdk.telegramLoginControllerStatusV1({
      path: { hash },
    });
    expect(result.response?.status).toBe(200);
    return result.data as TelegramLoginSessionStatusDto;
  }

  beforeAll(async () => {
    await admin.ensureBackendRunning();
    admin.loginAsAdmin();

    const key = await spawnAdmin('tg-login-admin');
    adminA.loginByApiKey(key);

    const created = await adminA.sdk.telegramBotsControllerCreateV1({
      body: {
        name: 'Login E2E Bot',
        botToken: `123456:AAH${admin.randomSha7}LoginBotToken`,
        botUsername: `login_${admin.randomSha7}_bot`,
        pluginType: 'AUTH',
      } as any,
    });
    expect(created.response?.status).toBe(201);
    const bot = created.data as TelegramBotDto;
    botId = bot.id;
    botUsername = bot.botUsername!;

    const enabled = await adminA.sdk.telegramBotsControllerUpdateV1({
      path: { id: botId },
      body: { isLoginActive: true } as any,
    });
    expect(enabled.response?.status).toBe(200);
    expect((enabled.data as TelegramBotDto).isLoginActive).toBe(true);

    prisma = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: process.env['DATABASE_URL']!,
      }),
    });
    // Read-only lookup of the webhook secret of the test-spawned login bot.
    const botRow = await prisma.telegramBot.findUnique({
      where: { id: botId },
      select: { webhookSecret: true },
    });
    expect(botRow?.webhookSecret).toBeTruthy();
    webhookSecret = botRow!.webhookSecret;
  });

  afterAll(async () => {
    try {
      await adminA.sdk.telegramBotsControllerRemoveV1({
        path: { id: botId },
      });
    } catch {
      // Best effort: the suite may have failed before creating the bot.
    }
    await prisma?.$disconnect();
    for (const id of [...createdLoginUsers, ...createdAdminUsers]) {
      await admin.removeAccountAsAdmin(id);
    }
  });

  it('reports enabled config with the active AUTH bot data', async () => {
    const result = await anon.sdk.telegramLoginControllerConfigV1();
    expect(result.response?.status).toBe(200);
    const config = result.data as TelegramLoginConfigDto;
    expect(config.enabled).toBe(true);
    expect(config.botName).toBe('Login E2E Bot');
    expect(config.botUsername).toBe(botUsername);
  });

  it('creates a session, polls PENDING and returns 404 for an unknown hash', async () => {
    const created = await createSession();

    expect(created.hash).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.url).toBe(
      `https://t.me/${botUsername}?start=${created.hash}`,
    );
    expect(created.botUsername).toBe(botUsername);
    const expiresAt = new Date(created.expiresAt).getTime();
    expect(expiresAt).toBeGreaterThan(Date.now() + 9 * 60_000);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + 10 * 60_000 + 5000);

    const pending = await pollStatus(created.hash);
    expect(pending.status).toBe('PENDING');
    expect(pending.apiKey).toBeUndefined();

    const missing = await anon.sdk.telegramLoginControllerStatusV1({
      path: { hash: 'unknown-hash' },
    });
    expect(missing.response?.status).toBe(404);
    expect(messageOf(missing.error)).toContain(
      'Telegram login session not found',
    );
  });

  it('reports EXPIRED for an expired session', async () => {
    const created = await createSession();

    // Expire the session created by this test: the public API has no fixture
    // knob for the TTL, so only this test-owned row is updated via Prisma.
    await prisma.telegramLoginSession.updateMany({
      where: { hash: createHashFromString(created.hash) },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const status = await pollStatus(created.hash);
    expect(status.status).toBe('EXPIRED');
    expect(status.apiKey).toBeUndefined();
  });

  it('confirms a session through the webhook, returns a working key once and CONSUMED on repeat', async () => {
    const created = await createSession();

    const webhook = await postWebhook(startUpdate(created.hash), webhookSecret);
    expect(webhook.status).toBe(200);

    const confirmed = await pollStatus(created.hash);
    expect(confirmed.status).toBe('CONFIRMED');
    expect(typeof confirmed.apiKey).toBe('string');
    expect(confirmed.apiKey!.length).toBeGreaterThan(0);

    const repeat = await pollStatus(created.hash);
    expect(repeat.status).toBe('CONSUMED');
    expect(repeat.apiKey).toBeUndefined();

    const userClient = new ActivityHelper();
    const profile = await userClient.loginAndFetchProfile(confirmed.apiKey!);
    expect(profile).toBeDefined();
    const profileData = profile as AuthProfileDto;
    expect(profileData.user.role).toBe('USER');
    expect(profileData.user.email).toBe(
      `telegram-${telegramUserId}@telegram.local`,
    );
    createdLoginUsers.push(profileData.user.id);

    // The issued key works for protected endpoints.
    const me = await userClient.getAuthProfile();
    expect(me?.user.id).toBe(profileData.user.id);
  }, 15_000);

  it('reuses the same USER on repeated login through the same account', async () => {
    const created = await createSession();
    const webhook = await postWebhook(startUpdate(created.hash), webhookSecret);
    expect(webhook.status).toBe(200);

    const confirmed = await pollStatus(created.hash);
    expect(confirmed.status).toBe('CONFIRMED');
    const userClient = new ActivityHelper();
    const profile = (await userClient.loginAndFetchProfile(
      confirmed.apiKey!,
    )) as AuthProfileDto;

    expect(profile.user.role).toBe('USER');
    expect(profile.user.email).toBe(
      `telegram-${telegramUserId}@telegram.local`,
    );
    expect(createdLoginUsers).toContain(profile.user.id);
  }, 15_000);

  it('serves login through an active MIXED bot', async () => {
    const moved = await adminA.sdk.telegramBotsControllerUpdateV1({
      path: { id: botId },
      body: { pluginType: 'MIXED' } as any,
    });
    expect(moved.response?.status).toBe(200);
    const movedBot = moved.data as TelegramBotDto;
    expect(movedBot.pluginType).toBe('MIXED');
    expect(movedBot.isLoginActive).toBe(true);

    const config = await anon.sdk.telegramLoginControllerConfigV1();
    expect(config.response?.status).toBe(200);
    expect((config.data as TelegramLoginConfigDto).enabled).toBe(true);
    expect((config.data as TelegramLoginConfigDto).botUsername).toBe(
      botUsername,
    );

    const created = await createSession();
    const webhook = await postWebhook(startUpdate(created.hash), webhookSecret);
    expect(webhook.status).toBe(200);
    const confirmed = await pollStatus(created.hash);
    expect(confirmed.status).toBe('CONFIRMED');
    expect(typeof confirmed.apiKey).toBe('string');
  }, 15_000);

  it('rejects a webhook without the valid secret before handling the update', async () => {
    const created = await createSession();
    const response = await postWebhook(
      startUpdate(created.hash),
      'wrong-secret',
    );
    expect(response.status).toBe(403);

    const status = await pollStatus(created.hash);
    expect(status.status).toBe('PENDING');
  }, 15_000);

  it('disables the public config and session creation when no login-active bot is set', async () => {
    const disabled = await adminA.sdk.telegramBotsControllerUpdateV1({
      path: { id: botId },
      body: { isLoginActive: false } as any,
    });
    expect(disabled.response?.status).toBe(200);

    const config = await anon.sdk.telegramLoginControllerConfigV1();
    expect(config.response?.status).toBe(200);
    expect((config.data as TelegramLoginConfigDto).enabled).toBe(false);
    expect((config.data as TelegramLoginConfigDto).botName).toBeNull();
    expect((config.data as TelegramLoginConfigDto).botUsername).toBeNull();

    const create = await anon.sdk.telegramLoginControllerCreateSessionV1();
    expect(create.response?.status).toBe(400);
    expect(messageOf(create.error)).toContain('Telegram login is unavailable');
  });
});
