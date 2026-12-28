import type {
  ChatControllerStreamEventsV1Data,
  ChatMessageDto,
  ChatStreamEventDto,
} from './generated/client/types.gen.js';
import { ActivityHelper } from './utils/activity-helper.js';
import { unwrap } from './utils/api-result.js';

/** Chat SSE endpoint (authenticated with the presented key like REST). */
const CHAT_STREAM_URL: ChatControllerStreamEventsV1Data['url'] =
  '/api/v1/chat/stream';

/** Main-menu description shown to fresh accounts (English is the default). */
const MENU_TEXT_EN =
  'KaufmanBot is your assistant bot for chat, time checks, settings ' +
  'and taxi ordering. Choose a section below:';
const MENU_TEXT_RU =
  'KaufmanBot — ваш бот-помощник для чата, проверки времени, ' +
  'настроек и заказа такси. Выберите раздел ниже:';

/** Plugin buttons of the menu in registration order. */
const MENU_BUTTONS_EN = [
  { title: 'Ping-Pong', callbackData: 'menu:open:ping-pong' },
  { title: 'Time', callbackData: 'menu:open:time' },
  { title: 'Settings', callbackData: 'menu:open:settings' },
  { title: 'Taxi', callbackData: 'menu:open:taxi' },
];
const MENU_BUTTONS_RU = [
  { title: 'Пинг-понг', callbackData: 'menu:open:ping-pong' },
  { title: 'Время', callbackData: 'menu:open:time' },
  { title: 'Настройки', callbackData: 'menu:open:settings' },
  { title: 'Такси', callbackData: 'menu:open:taxi' },
];

/** Automatic «Back to main menu» button appended to navigation screens. */
const BACK_BUTTON_EN = { title: 'Back to main menu', callbackData: 'menu:home' };

/** Time-plugin reply shape: `YYYY-MM-DD HH:mm:ss (<zone>)`. */
const TIME_REPLY = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \([^)]+\)$/;

/** Lets an SSE subscription reach the server before events are triggered. */
const sleep = (ms: number): Promise<void> =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Main menu (e2e, running backend): `/start` opens a new BOT message with
 * the localized bot description and one button per plugin (registration
 * order); menu -> plugin -> menu -> another plugin stay inside one message
 * (`edited: true` + stable `messageId` on SSE, one BOT row in history);
 * terminal `/ping`/`/time` replies outside the menu carry no menu button; a
 * button of an unknown plugin falls back to the main menu in the same row.
 *
 * Fixture hygiene: every account created here is removed by the seeded
 * admin afterwards; no seeded data is touched.
 */
describe('Bot main menu (e2e, running backend)', () => {
  const user = new ActivityHelper();
  const admin = new ActivityHelper();

  /** Every account created here is removed by the admin endpoint afterwards. */
  const createdUsers: string[] = [];

  beforeAll(async () => {
    await user.ensureBackendRunning();
    admin.loginAsAdmin();
  });

  afterAll(async () => {
    admin.loginAsAdmin();
    for (const id of createdUsers) {
      await admin.removeAccountAsAdmin(id);
    }
  });

  /** Registers a fresh account and presents its key (re-bound per test). */
  const registerUser = async (label: string): Promise<string> => {
    admin.loginAsAdmin();
    const registered = await admin.registerAccount(
      `test_${admin.randomSha7}_${label}@example.com`,
    );
    createdUsers.push(registered.user.id);
    user.loginByApiKey(registered.apiKey.key);
    return registered.user.id;
  };

  const send = async (content: string): Promise<ChatMessageDto> =>
    unwrap(
      await user.sdk.chatControllerSendMessageV1({ body: { content } }),
      `POST /chat/messages (${content})`,
    );

  const press = async (callbackData: string): Promise<ChatMessageDto> =>
    unwrap(
      await user.sdk.chatControllerSubmitButtonCallbackV1({
        body: { callbackData },
      }),
      `POST /chat/button-callbacks (${callbackData})`,
    );

  const history = async (): Promise<ChatMessageDto[]> =>
    unwrap(await user.sdk.chatControllerGetMessagesV1({}), 'GET /chat/messages');

  const botMessages = async (): Promise<ChatMessageDto[]> =>
    (await history()).filter((message) => message.senderRole === 'BOT');

  /** Polls the history until a BOT row satisfies `predicate`. */
  const waitForBot = async (
    predicate: (message: ChatMessageDto) => boolean,
    description: string,
    timeoutMs = 10_000,
  ): Promise<ChatMessageDto> => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const reply = [...(await botMessages())]
        .reverse()
        .find((message) => predicate(message));
      if (reply) {
        return reply;
      }
      if (Date.now() > deadline) {
        throw new Error(`no BOT reply matched: ${description}`);
      }
      await sleep(150);
    }
  };

  /** Waits for an SSE event matching `predicate` starting at `fromIndex`. */
  const waitForSseEvent = async (
    events: ChatStreamEventDto[],
    fromIndex: number,
    predicate: (event: ChatStreamEventDto) => boolean,
    description: string,
    timeoutMs = 10_000,
  ): Promise<{ event: ChatStreamEventDto; nextIndex: number }> => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const index = events.slice(fromIndex).findIndex(predicate);
      if (index >= 0) {
        return {
          event: events[fromIndex + index],
          nextIndex: fromIndex + index + 1,
        };
      }
      if (Date.now() > deadline) {
        throw new Error(`no SSE event matched: ${description}`);
      }
      await sleep(100);
    }
  };

  /** Sends probe texts until one echoes back, proving the SSE is live. */
  const ensureSseLive = async (events: ChatStreamEventDto[]): Promise<number> => {
    let fromIndex = 0;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const probe = `menu-sse-probe-${attempt}`;
      unwrap(
        await user.sdk.chatControllerSendMessageV1({
          body: { content: probe },
        }),
        `POST /chat/messages (${probe})`,
      );
      const deadline = Date.now() + 2_000;
      for (;;) {
        const index = events
          .slice(fromIndex)
          .findIndex((event) => event.senderRole === 'USER' && event.content === probe);
        if (index >= 0) {
          return fromIndex + index + 1;
        }
        if (Date.now() > deadline) break;
        await sleep(100);
      }
      fromIndex = events.length;
    }
    throw new Error('the SSE stream never became live (no probe echo)');
  };

  it('shows the localized main menu with all plugin buttons on /start', async () => {
    await registerUser('menu_start');

    await send('/start');
    const menu = await waitForBot(
      (message) => message.content === MENU_TEXT_EN,
      'English main menu',
    );
    expect(menu.buttons).toEqual(MENU_BUTTONS_EN);

    // The description and captions follow the active user language.
    unwrap(
      await user.sdk.authControllerUpdateMeV1({ body: { language: 'ru' } }),
      'PATCH /auth/me (ru)',
    );
    await send('  /START  ');
    const ruMenu = await waitForBot(
      (message) => message.content === MENU_TEXT_RU,
      'Russian main menu',
    );
    expect(ruMenu.id).not.toBe(menu.id);
    expect(ruMenu.buttons).toEqual(MENU_BUTTONS_RU);
  });

  it('navigates menu -> plugin -> menu -> another plugin in one message', async () => {
    await registerUser('menu_inplace');

    const events: ChatStreamEventDto[] = [];
    const subscription = user
      .sse<ChatStreamEventDto>({ url: CHAT_STREAM_URL })
      .subscribe((event) => events.push(event));
    try {
      const fromIndex = await ensureSseLive(events);

      await send('/start');
      const menu = await waitForBot(
        (message) => message.content === MENU_TEXT_EN,
        'main menu',
      );
      const menuEvent = await waitForSseEvent(
        events,
        fromIndex,
        (event) =>
          event.senderRole === 'BOT' &&
          event.messageId === menu.id &&
          event.content === MENU_TEXT_EN,
        'main menu event',
      );
      expect(menuEvent.event.edited).toBe(false);
      expect(await botMessages()).toHaveLength(1);

      // Menu -> taxi: the menu row becomes the first wizard screen.
      await press('menu:open:taxi');
      const taxiEvent = await waitForSseEvent(
        events,
        menuEvent.nextIndex,
        (event) =>
          event.senderRole === 'BOT' &&
          event.edited === true &&
          event.messageId === menu.id &&
          event.content.includes('Step 1/'),
        'edited taxi screen',
      );
      expect(taxiEvent.event.buttons?.at(-1)).toEqual(BACK_BUTTON_EN);
      expect(taxiEvent.event.buttons?.length ?? 0).toBeLessThanOrEqual(12);
      expect(await botMessages()).toHaveLength(1);

      // Taxi -> menu: the same row shows the main menu again.
      await press('menu:home');
      const homeEvent = await waitForSseEvent(
        events,
        taxiEvent.nextIndex,
        (event) =>
          event.senderRole === 'BOT' &&
          event.edited === true &&
          event.messageId === menu.id &&
          event.content === MENU_TEXT_EN,
        'edited main menu from taxi',
      );
      expect(homeEvent.event.buttons).toEqual(MENU_BUTTONS_EN);
      expect(await botMessages()).toHaveLength(1);

      // Menu -> settings: still the same message, settings screen has the
      // language buttons plus the automatic menu button.
      await press('menu:open:settings');
      const settingsEvent = await waitForSseEvent(
        events,
        homeEvent.nextIndex,
        (event) =>
          event.senderRole === 'BOT' &&
          event.edited === true &&
          event.messageId === menu.id &&
          event.content.includes('Active language: en'),
        'edited settings screen',
      );
      expect(settingsEvent.event.buttons).toEqual([
        { title: '✓ English', callbackData: 'settings:language:en' },
        { title: 'Русский', callbackData: 'settings:language:ru' },
        BACK_BUTTON_EN,
      ]);

      // Settings -> menu: back in the same row, history never grew.
      await press('menu:home');
      await waitForSseEvent(
        events,
        settingsEvent.nextIndex,
        (event) =>
          event.senderRole === 'BOT' &&
          event.edited === true &&
          event.messageId === menu.id &&
          event.content === MENU_TEXT_EN,
        'edited main menu from settings',
      );

      const bots = await botMessages();
      expect(bots).toHaveLength(1);
      expect(bots[0]!.id).toBe(menu.id);
      expect(bots[0]!.content).toBe(MENU_TEXT_EN);
      expect(bots[0]!.buttons).toEqual(MENU_BUTTONS_EN);
    } finally {
      subscription.unsubscribe();
    }
  }, 30_000);

  it('keeps terminal /ping and /time replies free of the menu button', async () => {
    await registerUser('menu_terminal');

    const sendExpectingNewBot = async (
      content: string,
    ): Promise<ChatMessageDto> => {
      const before = (await botMessages()).length;
      await send(content);
      const deadline = Date.now() + 10_000;
      for (;;) {
        const bots = await botMessages();
        if (bots.length > before) {
          return bots[bots.length - 1]!;
        }
        if (Date.now() > deadline) {
          throw new Error(`no new BOT reply for ${content}`);
        }
        await sleep(150);
      }
    };

    for (const command of ['ping', '/ping', 'PING', '  /PING  ']) {
      const reply = await sendExpectingNewBot(command);
      expect(reply.content, command).toBe('pong');
      expect(reply.buttons ?? null, command).toBeNull();
    }

    for (const command of ['time', '/time']) {
      const reply = await sendExpectingNewBot(command);
      expect(reply.content, command).toMatch(TIME_REPLY);
      expect(reply.buttons ?? null, command).toBeNull();
    }

    expect(await botMessages()).toHaveLength(6);
  }, 30_000);

  it('falls back to the main menu when opening an unknown plugin', async () => {
    await registerUser('menu_unknown');

    const events: ChatStreamEventDto[] = [];
    const subscription = user
      .sse<ChatStreamEventDto>({ url: CHAT_STREAM_URL })
      .subscribe((event) => events.push(event));
    try {
      const fromIndex = await ensureSseLive(events);
      await send('/start');
      const menu = await waitForBot(
        (message) => message.content === MENU_TEXT_EN,
        'main menu',
      );
      const menuEvent = await waitForSseEvent(
        events,
        fromIndex,
        (event) =>
          event.senderRole === 'BOT' &&
          event.messageId === menu.id &&
          event.content === MENU_TEXT_EN,
        'main menu event',
      );

      // The stale button edits the same row back to the main menu instead of
      // failing or appending another message.
      await press('menu:open:ghost');
      const fallbackEvent = await waitForSseEvent(
        events,
        menuEvent.nextIndex,
        (event) =>
          event.senderRole === 'BOT' &&
          event.edited === true &&
          event.messageId === menu.id &&
          event.content === MENU_TEXT_EN,
        'menu fallback in the same row',
      );
      expect(fallbackEvent.event.buttons).toEqual(MENU_BUTTONS_EN);

      const bots = await botMessages();
      expect(bots).toHaveLength(1);
      expect(bots[0]!.id).toBe(menu.id);
      expect(bots[0]!.buttons).toEqual(MENU_BUTTONS_EN);
    } finally {
      subscription.unsubscribe();
    }
  }, 30_000);
});
