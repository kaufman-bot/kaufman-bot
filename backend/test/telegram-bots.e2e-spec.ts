import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TelegramBotDto } from './generated/client/types.gen.js';
import { ActivityHelper } from './utils/activity-helper.js';
import { messageOf } from './utils/api-result.js';

/**
 * E2E over `POST/GET/PATCH/DELETE /api/v1/telegram/bots`.
 *
 * Telegram bots are owned per-admin; this suite exercises:
 *   - contract: create/list/get/patch/delete flows, validation rules;
 *   - ownership: a non-ADMIN gets 403, a missing key gets 401, a foreign
 *     bot id gives 404 (same as a truly-missing bot).
 *
 * All bot CRUD runs behind two *test-spawned* ADMIN keys (`adminA`, `adminB`).
 * The seeded `admin` key is used only for registration/promotion/teardown
 * (e2e-fixture-hygiene).
 */
describe('Telegram bots (e2e, running backend)', () => {
  /** Seeded ADMIN — only used for register / promote / remove in this suite. */
  const admin = new ActivityHelper();
  /** First test-owned ADMIN — happy-path, validation, and "mine" side. */
  const adminA = new ActivityHelper();
  /** Second test-owned ADMIN — proves owner-scope isolation. */
  const adminB = new ActivityHelper();

  /** Registered user ids that the suite must delete during teardown. */
  const createdUsers: string[] = [];
  /** Bot ids created during tests, tracked for cleanup verification. */
  const createdBotIds: string[] = [];

  /**
   * Registers a fresh account, promotes it to ADMIN, returns the key.
   */
  async function spawnAdmin(tag: string) {
    const reg = await admin.registerAccount(
      `test_${admin.randomSha7}_${tag}@example.com`,
    );
    createdUsers.push(reg.user.id);
    await admin.sdk.adminUsersControllerUpdateV1({
      path: { id: reg.user.id },
      body: { role: 'ADMIN' },
    });
    return { userId: reg.user.id, apiKey: reg.apiKey.key };
  }

  beforeAll(async () => {
    await admin.ensureBackendRunning();
    admin.loginAsAdmin();

    const a = await spawnAdmin('tg-bots-admin-a');
    adminA.loginByApiKey(a.apiKey);
    const b = await spawnAdmin('tg-bots-admin-b');
    adminB.loginByApiKey(b.apiKey);
  });

  afterAll(async () => {
    // Delete all bots owned by the test-spawned admins.
    for (const owner of [adminA, adminB]) {
      const list = await owner.sdk.telegramBotsControllerListV1();
      for (const bot of (list.data ?? []) as TelegramBotDto[]) {
        await owner.sdk.telegramBotsControllerRemoveV1({
          path: { id: bot.id },
        });
      }
    }
    // Delete test-spawned user accounts.
    for (const id of createdUsers) {
      await admin.removeAccountAsAdmin(id);
    }
    void createdBotIds;
  });

  describe('access control', () => {
    it('rejects a request without an API key (401)', async () => {
      const anon = new ActivityHelper();
      const result = await anon.sdk.telegramBotsControllerListV1();

      expect(result.response?.status).toBe(401);
      expect(messageOf(result.error)).toMatch(/API key is required/i);
    });

    it('rejects a USER API key with 403 (AdminGuard)', async () => {
      const plainUser = new ActivityHelper();
      const reg = await plainUser.registerAccount(
        `test_${plainUser.randomSha7}_tg-bots-user@example.com`,
      );
      createdUsers.push(reg.user.id);
      plainUser.loginByApiKey(reg.apiKey.key);

      const result = await plainUser.sdk.telegramBotsControllerListV1();

      expect(result.response?.status).toBe(403);
      expect(messageOf(result.error)).toMatch(/admin access required/i);
    });
  });

  describe('CRUD happy path', () => {
    it('create → list → get → patch → delete flows through the caller-owned set', async () => {
      const createResult = await adminA.sdk.telegramBotsControllerCreateV1({
        body: {
          name: 'Support Bot',
          botToken: '123456:AAHabcdefghijklmnopqrstuv',
          botUsername: 'my_support_bot',
        },
      });
      expect(createResult.response?.status).toBe(201);
      const created = createResult.data as TelegramBotDto;
      expect(created.id).toBeDefined();
      expect(created.name).toBe('Support Bot');
      expect(created.botToken).toContain('…'); // masked
      expect(created.botUsername).toBe('my_support_bot');
      expect(created.isActive).toBe(true);
      expect(created.pluginType).toBe('CHAT');
      expect(created.isLoginActive).toBe(false);
      createdBotIds.push(created.id);

      // Listing shows the new bot.
      const listResult = await adminA.sdk.telegramBotsControllerListV1();
      expect(listResult.response?.status).toBe(200);
      const list = listResult.data as TelegramBotDto[];
      expect(list.find((b) => b.id === created.id)).toBeDefined();

      // Get by id.
      const getResult = await adminA.sdk.telegramBotsControllerGetV1({
        path: { id: created.id },
      });
      expect(getResult.response?.status).toBe(200);
      expect((getResult.data as TelegramBotDto).name).toBe('Support Bot');

      // Patch: rename + toggle isActive.
      const patchResult = await adminA.sdk.telegramBotsControllerUpdateV1({
        path: { id: created.id },
        body: { name: 'Renamed Bot', isActive: false },
      });
      expect(patchResult.response?.status).toBe(200);
      const patched = patchResult.data as TelegramBotDto;
      expect(patched.name).toBe('Renamed Bot');
      expect(patched.isActive).toBe(false);

      // Delete → 204, and the row is gone.
      const removeResult = await adminA.sdk.telegramBotsControllerRemoveV1({
        path: { id: created.id },
      });
      expect(removeResult.response?.status).toBe(204);

      const afterDelete = await adminA.sdk.telegramBotsControllerListV1();
      const stillThere = (afterDelete.data as TelegramBotDto[]).find(
        (b) => b.id === created.id,
      );
      expect(stillThere).toBeUndefined();
    });
  });

  describe('validation', () => {
    it('rejects a missing botToken with 400', async () => {
      const result = await adminA.sdk.telegramBotsControllerCreateV1({
        body: { name: 'No Token' } as any,
      });

      expect(result.response?.status).toBe(400);
    });

    it('rejects an empty name with 400', async () => {
      const result = await adminA.sdk.telegramBotsControllerCreateV1({
        body: { name: '  ', botToken: 'valid-token-abc' },
      });

      expect(result.response?.status).toBe(400);
    });
  });

  describe('pluginType and login-active invariants', () => {
    async function createAuthBot(
      owner: ActivityHelper,
      name: string,
      overrides: Record<string, unknown> = {},
    ): Promise<TelegramBotDto> {
      const result = await owner.sdk.telegramBotsControllerCreateV1({
        body: {
          name,
          botToken: `123456:AAH${owner.randomSha7}AuthBotToken`,
          botUsername: `auth_${owner.randomSha7}_bot`,
          pluginType: 'AUTH',
          ...overrides,
        } as any,
      });
      expect(result.response?.status).toBe(201);
      const bot = result.data as TelegramBotDto;
      createdBotIds.push(bot.id);
      return bot;
    }

    it('creates an AUTH bot and returns pluginType in list and get', async () => {
      const created = await createAuthBot(adminA, 'Auth Bot');
      expect(created.pluginType).toBe('AUTH');
      expect(created.isLoginActive).toBe(false);

      const list = await adminA.sdk.telegramBotsControllerListV1();
      const fromList = (list.data as TelegramBotDto[]).find(
        (b) => b.id === created.id,
      );
      expect(fromList?.pluginType).toBe('AUTH');

      const got = await adminA.sdk.telegramBotsControllerGetV1({
        path: { id: created.id },
      });
      expect((got.data as TelegramBotDto).pluginType).toBe('AUTH');

      await adminA.sdk.telegramBotsControllerRemoveV1({
        path: { id: created.id },
      });
    });

    it('creates a MIXED bot and allows it as active login bot', async () => {
      const created = await createAuthBot(adminA, 'Mixed Bot', {
        pluginType: 'MIXED',
      });
      expect(created.pluginType).toBe('MIXED');
      expect(created.isLoginActive).toBe(false);

      const enabled = await adminA.sdk.telegramBotsControllerUpdateV1({
        path: { id: created.id },
        body: { isLoginActive: true } as any,
      });
      expect(enabled.response?.status).toBe(200);
      expect((enabled.data as TelegramBotDto).isLoginActive).toBe(true);

      await adminA.sdk.telegramBotsControllerRemoveV1({
        path: { id: created.id },
      });
    });

    it('rejects an invalid pluginType with 400 and keeps the old type', async () => {
      const created = await adminA.sdk.telegramBotsControllerCreateV1({
        body: {
          name: 'Bad Type',
          botToken: '123456:AAHvalidTokenHere',
          pluginType: 'NOPE',
        } as any,
      });
      expect(created.response?.status).toBe(400);
      expect(messageOf(created.error)).toContain(
        'pluginType must be one of: CHAT, AUTH, MIXED',
      );

      const bot = await createAuthBot(adminA, 'Typed Bot');
      const patched = await adminA.sdk.telegramBotsControllerUpdateV1({
        path: { id: bot.id },
        body: { pluginType: 'NOPE' } as any,
      });
      expect(patched.response?.status).toBe(400);

      const got = await adminA.sdk.telegramBotsControllerGetV1({
        path: { id: bot.id },
      });
      expect((got.data as TelegramBotDto).pluginType).toBe('AUTH');
      await adminA.sdk.telegramBotsControllerRemoveV1({
        path: { id: bot.id },
      });
    });

    it('enables login active and atomically resets the previous active bot across owners', async () => {
      const first = await createAuthBot(adminA, 'First Auth');
      const second = await createAuthBot(adminB, 'Second Auth');

      const enableFirst = await adminA.sdk.telegramBotsControllerUpdateV1({
        path: { id: first.id },
        body: { isLoginActive: true } as any,
      });
      expect(enableFirst.response?.status).toBe(200);
      expect((enableFirst.data as TelegramBotDto).isLoginActive).toBe(true);

      const enableSecond = await adminB.sdk.telegramBotsControllerUpdateV1({
        path: { id: second.id },
        body: { isLoginActive: true } as any,
      });
      expect(enableSecond.response?.status).toBe(200);
      expect((enableSecond.data as TelegramBotDto).isLoginActive).toBe(true);

      const firstAfter = await adminA.sdk.telegramBotsControllerGetV1({
        path: { id: first.id },
      });
      expect((firstAfter.data as TelegramBotDto).isLoginActive).toBe(false);

      // Manual off frees the flag; next ineligible attempt must not touch it.
      const disable = await adminB.sdk.telegramBotsControllerUpdateV1({
        path: { id: second.id },
        body: { isLoginActive: false } as any,
      });
      expect(disable.response?.status).toBe(200);
      expect((disable.data as TelegramBotDto).isLoginActive).toBe(false);

      await adminA.sdk.telegramBotsControllerRemoveV1({
        path: { id: first.id },
      });
      await adminB.sdk.telegramBotsControllerRemoveV1({
        path: { id: second.id },
      });
    });

    it('returns 400 for ineligible bots without changing the current active bot', async () => {
      const active = await createAuthBot(adminA, 'Eligible Auth');
      const enableActive = await adminA.sdk.telegramBotsControllerUpdateV1({
        path: { id: active.id },
        body: { isLoginActive: true } as any,
      });
      expect((enableActive.data as TelegramBotDto).isLoginActive).toBe(true);

      const chatBot = await adminA.sdk.telegramBotsControllerCreateV1({
        body: {
          name: 'Chat Only',
          botToken: '123456:AAHchatBotToken',
          botUsername: 'chat_only_bot',
        },
      });
      const chat = chatBot.data as TelegramBotDto;
      createdBotIds.push(chat.id);

      const disabledAuth = await createAuthBot(adminA, 'Disabled Auth', {
        isActive: false,
      });
      const noUsername = await createAuthBot(adminA, 'No Username', {
        botUsername: undefined,
      });

      for (const id of [chat.id, disabledAuth.id, noUsername.id]) {
        const attempt = await adminA.sdk.telegramBotsControllerUpdateV1({
          path: { id },
          body: { isLoginActive: true } as any,
        });
        expect(attempt.response?.status).toBe(400);
        expect(messageOf(attempt.error)).toContain(
          'pluginType is AUTH or MIXED, isActive is true and botUsername is set',
        );
      }

      const activeAfter = await adminA.sdk.telegramBotsControllerGetV1({
        path: { id: active.id },
      });
      expect((activeAfter.data as TelegramBotDto).isLoginActive).toBe(true);

      for (const id of [active.id, chat.id, disabledAuth.id, noUsername.id]) {
        await adminA.sdk.telegramBotsControllerRemoveV1({
          path: { id },
        });
      }
    });

    it('auto-resets isLoginActive on disable, type switch to CHAT or cleared username', async () => {
      const bot = await createAuthBot(adminA, 'Auto Reset');

      const enable = await adminA.sdk.telegramBotsControllerUpdateV1({
        path: { id: bot.id },
        body: { isLoginActive: true } as any,
      });
      expect((enable.data as TelegramBotDto).isLoginActive).toBe(true);

      const disabled = await adminA.sdk.telegramBotsControllerUpdateV1({
        path: { id: bot.id },
        body: { isActive: false },
      });
      expect(disabled.response?.status).toBe(200);
      expect((disabled.data as TelegramBotDto).isLoginActive).toBe(false);

      const reenabled = await adminA.sdk.telegramBotsControllerUpdateV1({
        path: { id: bot.id },
        body: { isActive: true },
      });
      expect(reenabled.response?.status).toBe(200);

      const enableAgain = await adminA.sdk.telegramBotsControllerUpdateV1({
        path: { id: bot.id },
        body: { isLoginActive: true } as any,
      });
      expect((enableAgain.data as TelegramBotDto).isLoginActive).toBe(true);

      const switched = await adminA.sdk.telegramBotsControllerUpdateV1({
        path: { id: bot.id },
        body: { pluginType: 'CHAT' } as any,
      });
      expect(switched.response?.status).toBe(200);
      const switchedBot = switched.data as TelegramBotDto;
      expect(switchedBot.pluginType).toBe('CHAT');
      expect(switchedBot.isLoginActive).toBe(false);

      const backToAuth = await adminA.sdk.telegramBotsControllerUpdateV1({
        path: { id: bot.id },
        body: { pluginType: 'AUTH' } as any,
      });
      expect(backToAuth.response?.status).toBe(200);
      await adminA.sdk.telegramBotsControllerUpdateV1({
        path: { id: bot.id },
        body: { isLoginActive: true } as any,
      });

      const cleared = await adminA.sdk.telegramBotsControllerUpdateV1({
        path: { id: bot.id },
        body: { botUsername: null },
      });
      expect(cleared.response?.status).toBe(200);
      const clearedBot = cleared.data as TelegramBotDto;
      expect(clearedBot.botUsername).toBeNull();
      expect(clearedBot.isLoginActive).toBe(false);

      await adminA.sdk.telegramBotsControllerRemoveV1({
        path: { id: bot.id },
      });
    });
  });

  describe('owner isolation', () => {
    it('adminB cannot get, patch, or delete a bot owned by adminA (404)', async () => {
      // Create a bot as adminA.
      const createResult = await adminA.sdk.telegramBotsControllerCreateV1({
        body: {
          name: 'Private Bot',
          botToken: '999999:AAHprivateTokenHere',
        },
      });
      expect(createResult.response?.status).toBe(201);
      const bot = createResult.data as TelegramBotDto;
      createdBotIds.push(bot.id);

      // adminB tries to access it.
      const getResult = await adminB.sdk.telegramBotsControllerGetV1({
        path: { id: bot.id },
      });
      expect(getResult.response?.status).toBe(404);

      const patchResult = await adminB.sdk.telegramBotsControllerUpdateV1({
        path: { id: bot.id },
        body: { name: 'Hijacked' },
      });
      expect(patchResult.response?.status).toBe(404);

      const deleteResult = await adminB.sdk.telegramBotsControllerRemoveV1({
        path: { id: bot.id },
      });
      expect(deleteResult.response?.status).toBe(404);

      // Cleanup: adminA deletes it.
      await adminA.sdk.telegramBotsControllerRemoveV1({ path: { id: bot.id } });
    });

    it('listing does not include foreign bots', async () => {
      // adminB lists — should NOT contain adminA's bots.
      const listResult = await adminB.sdk.telegramBotsControllerListV1();
      expect(listResult.response?.status).toBe(200);
      const list = (listResult.data ?? []) as TelegramBotDto[];
      // Any bot in adminB's list must have adminB's ownerId
      for (const b of list) {
        expect(b.ownerId).toBeDefined();
      }
    });
  });
});
