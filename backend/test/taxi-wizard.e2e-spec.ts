import type {
  ChatMessageDto,
  ChatStreamEventDto,
  TaxiCityDto,
} from './generated/client/types.gen.js';
import { ActivityHelper } from './utils/activity-helper.js';
import { unwrap } from './utils/api-result.js';
import type { SequenceStep } from './utils/taxi-dynamic-steps.js';
import {
  loadDynamicSequence,
  optionForStep,
  screenOfServices,
  screenOfSystemKey,
  totalScreens,
} from './utils/taxi-dynamic-steps.js';

/**
 * Exact English replies the wizard sends for the refusal/exit branches
 * (TEXTS in src/plugins/taxi.plugin.ts) — fresh accounts default to `en`,
 * so the whole suite asserts the English contract.
 */
const NO_PRICE_TEXT =
  'No price is set for this route yet. Start over: send /taxi.';
const NO_CAR_TEXT =
  'There is no free car matching your request (seats, equipment or ' +
  'color) right now. Change the request via /taxi or try again later — ' +
  'your draft is kept.';
const CANCELLED_TEXT = 'The taxi wizard is cancelled, the draft is deleted.';

/** Automatic «Back to main menu» button appended to navigation screens. */
const MENU_BACK_EN = { title: 'Back to main menu', callbackData: 'menu:home' };

/**
 * E2E over the taxi ORDER WIZARD (running backend), driven like a real
 * chat client:
 *   - steps arrive both through the user's SSE stream (GET /chat/stream)
 *     and the persisted history after POST /chat/messages with `/taxi` and
 *     POST /chat/button-callbacks presses;
 *   - a half-finished draft is resumed by another `/taxi` and deleted by
 *     «Отмена»;
 *   - confirming an unpriced route is refused twice while the draft is
 *     kept, and no NEW order reaches the admin list;
 *   - the dynamic color step filters the auto-assignment: with only a free
 *     white car a black-choice rider is refused with the draft kept, and
 *     once a black car appears his repeated confirm succeeds with it;
 *   - a white-choice rider walks the busy/free cycle through the wizard's
 *     own eyes: the only car is assigned, a second rider is refused with
 *     the draft kept, and after the admin completes the first order
 *     (COMPLETED) the second rider's repeated confirm succeeds with the
 *     same car.
 *
 * Fixture hygiene (skill `e2e-fixture-hygiene`): the suite creates only
 * its own cities (sha-suffixed), one service, one driver with cars, and
 * tracks every id for teardown; seeded dictionaries (Москва, the dynamic
 * wizard steps with their options) are read-only — only *used*. The single
 * price row (A↔B) cascades away when the cities are deleted, so no matrix
 * restore is needed. Rider accounts are removed first (their orders and
 * drafts cascade, freeing cars and cities); the test-spawned ADMIN is
 * removed last. The SSE liveness probes are ordinary user chatter in the
 * rider's own conversation and disappear with the account.
 */
describe('Taxi wizard over the chat API (e2e, running backend)', () => {
  /** Seeded ADMIN — only used for `admin/users` side calls in this suite. */
  const admin = new ActivityHelper();
  /** Test-owned ADMIN — dictionary/matrix/order calls below. */
  const adminA = new ActivityHelper();
  /** Rider A: SSE/history, draft-resume, back-nav and assignment scenarios. */
  const riderA = new ActivityHelper();
  /** Rider B: the busy-car retry scenario (white choice). */
  const riderB = new ActivityHelper();
  /** Rider C: the color-filter scenario (black choice, draft kept). */
  const riderC = new ActivityHelper();

  /** Rider accounts removed first in teardown (their orders cascade). */
  const createdUsers: string[] = [];
  /** The test-spawned ADMIN's own account — removed last (its key cleans up). */
  let adminAUserId = '';
  const createdCityIds: string[] = [];
  const createdServiceIds: string[] = [];
  const createdDriverIds: string[] = [];

  /** Test-spawned keys, re-presented in teardown. */
  let adminAKey = '';

  /** Wizard route cities (1000 km / 1200 km — both above the seeded 700). */
  let cityA!: TaxiCityDto;
  let cityB!: TaxiCityDto;

  let riderAEmail = '';
  let riderBEmail = '';
  let riderCEmail = '';

  beforeAll(async () => {
    await admin.ensureBackendRunning();
    admin.loginAsAdmin();

    const spawned = await admin.registerAccount(
      `test_${admin.randomSha7}_taxi_wizard@example.com`,
    );
    adminAUserId = spawned.user.id;
    await admin.sdk.adminUsersControllerUpdateV1({
      path: { id: spawned.user.id },
      body: { role: 'ADMIN' },
    });
    adminAKey = spawned.apiKey.key;
    adminA.loginByApiKey(adminAKey);

    cityA = unwrap(
      await adminA.sdk.taxiCatalogControllerCreateCityV1({
        body: { name: `e2e-Откуда-${admin.randomSha7}`, distanceKm: 1000 },
      }),
      'POST /taxi/cities (cityA)',
    );
    createdCityIds.push(cityA.id);
    cityB = unwrap(
      await adminA.sdk.taxiCatalogControllerCreateCityV1({
        body: { name: `e2e-Куда-${admin.randomSha7}`, distanceKm: 1200 },
      }),
      'POST /taxi/cities (cityB)',
    );
    createdCityIds.push(cityB.id);

    const first = await admin.registerAccount(
      `test_${admin.randomSha7}_taxi_rider_a@example.com`,
    );
    createdUsers.push(first.user.id);
    riderAEmail = first.user.email;
    riderA.loginByApiKey(first.apiKey.key);

    const second = await admin.registerAccount(
      `test_${admin.randomSha7}_taxi_rider_b@example.com`,
    );
    createdUsers.push(second.user.id);
    riderBEmail = second.user.email;
    riderB.loginByApiKey(second.apiKey.key);

    const third = await admin.registerAccount(
      `test_${admin.randomSha7}_taxi_rider_c@example.com`,
    );
    createdUsers.push(third.user.id);
    riderCEmail = third.user.email;
    riderC.loginByApiKey(third.apiKey.key);
  });

  afterAll(async () => {
    // 1. Users first: removing a user cascades his taxi orders and drafts,
    //    so cities stop being referenced and cars stop being busy.
    admin.loginAsAdmin();
    for (const id of createdUsers) {
      await admin.removeAccountAsAdmin(id);
    }

    adminA.loginByApiKey(adminAKey);
    for (const id of createdDriverIds) {
      const result = await adminA.sdk.taxiCatalogControllerRemoveDriverV1({
        path: { id },
      });
      expect([204, 404]).toContain(result.response?.status);
    }
    for (const id of createdServiceIds) {
      const result = await adminA.sdk.taxiCatalogControllerRemoveServiceV1({
        path: { id },
      });
      expect([204, 404]).toContain(result.response?.status);
    }
    for (const id of createdCityIds) {
      const result = await adminA.sdk.taxiCatalogControllerRemoveCityV1({
        path: { id },
      });
      // Deleting a city cascades every price pair involving it (the A↔B row).
      expect([204, 404]).toContain(result.response?.status);
    }

    // 2. Finally drop the test-spawned ADMIN account — after its key did
    //    the dictionary cleanup above.
    if (adminAUserId) {
      await admin.removeAccountAsAdmin(adminAUserId);
    }
  });

  /* ------------------------------ chat helpers ------------------------------ */

  /**
   * Stable identity of one wizard screen: navigation presses EDIT the
   * current bot row in place (chat-message-editing), so a fresh screen is
   * detected by its (id, content, buttons) signature — the id alone never
   * changes on an edit, and equal content alone would miss a fresh row
   * (e.g. a /taxi resume that re-renders the same step).
   */
  const screenSignature = (message: ChatMessageDto): string =>
    `${message.id}|${message.content}|${JSON.stringify(message.buttons ?? [])}`;

  /**
   * Waits for a BOT screen different from `previous`. The backend normally
   * persists the plugin reply before the POST returns, but the periodic
   * recovery sweep may claim a just-created task first and deliver the
   * reply a moment later (bot-plugins.service.ts, SWEEP_INTERVAL_MS) — the
   * poll absorbs that race.
   */
  const waitForBotReply = async (
    rider: ActivityHelper,
    previous: ChatMessageDto | null,
  ): Promise<ChatMessageDto> => {
    const deadline = Date.now() + 10_000;
    const baseline = previous ? screenSignature(previous) : null;
    for (;;) {
      const history = unwrap(
        await rider.sdk.chatControllerGetMessagesV1({}),
        'GET /chat/messages',
      );
      const reply = [...history]
        .reverse()
        .find((message) => message.senderRole === 'BOT');
      if (reply && screenSignature(reply) !== baseline) {
        // Design D4: every wizard step must stay within the platform's
        // 12-button cap — the dispatcher silently drops invalid replies, so
        // a violation here means a broken (unanswered) step elsewhere.
        expect(reply.buttons?.length ?? 0).toBeLessThanOrEqual(12);
        return reply;
      }
      if (Date.now() > deadline) {
        throw new Error(
          `the taxi plugin did not reply within 10s (previous bot screen: ${previous?.id ?? 'none'})`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  };

  /** Performs one wizard interaction and waits for its fresh screen. */
  const wizardStep = async (
    rider: ActivityHelper,
    previous: ChatMessageDto | null,
    action: () => Promise<void>,
  ): Promise<ChatMessageDto> => {
    await action();
    return waitForBotReply(rider, previous);
  };

  const buttonOf = (
    reply: ChatMessageDto,
    callbackData: string,
  ): { title: string; callbackData: string } | undefined =>
    reply.buttons?.find((button) => button.callbackData === callbackData);

  /** Payload match that tolerates the page suffix on svc buttons. */
  const matchesPayload = (
    button: { callbackData: string },
    target: string,
  ): boolean =>
    button.callbackData === target ||
    button.callbackData.startsWith(`${target}:`);

  /**
   * Finds a wizard button across the step's pages (design D4: long
   * dictionaries render in 7-item portions): walks forward via the highest
   * `taxi:page:` nav button until the target becomes visible, mimicking a
   * real user paging through the step.
   */
  const findButtonAcrossPages = async (
    rider: ActivityHelper,
    startReply: ChatMessageDto,
    target: string,
  ): Promise<{
    reply: ChatMessageDto;
    button: { title: string; callbackData: string };
  }> => {
    let reply = startReply;
    const visited = new Set<string>();
    for (let hop = 0; hop < 10; hop += 1) {
      // Re-anchor on the live row: page presses EDIT the shared wizard row
      // in place, so the caller's snapshot may lag the screen the row
      // actually shows right now.
      const history = unwrap(
        await rider.sdk.chatControllerGetMessagesV1({}),
        'GET /chat/messages',
      );
      reply =
        [...history]
          .reverse()
          .find((message) => message.senderRole === 'BOT') ?? reply;
      // A page ping-pong (page 1 -> 2 -> 1) means the target is not in the
      // list at all: fail as unreachable instead of burning all 10 hops.
      const signature = screenSignature(reply);
      if (visited.has(signature)) {
        throw new Error(
          `wizard button ${target} unreachable: paged back to an already visited screen`,
        );
      }
      visited.add(signature);
      const button = reply.buttons?.find((b) => matchesPayload(b, target));
      if (button) {
        return { reply, button };
      }
      const navPages = (reply.buttons ?? [])
        .map((b) => /^taxi:page:(\d+)$/.exec(b.callbackData))
        .filter((match): match is RegExpExecArray => match !== null)
        .map((match) => Number(match[1]));
      if (navPages.length === 0) {
        throw new Error(
          `wizard button ${target} unreachable: no page navigation on "${reply.content.slice(0, 60)}"`,
        );
      }
      reply = await wizardStep(rider, reply, () =>
        press(rider, `taxi:page:${Math.max(...navPages)}`),
      );
    }
    throw new Error(
      `wizard button ${target} unreachable: not found within 10 page hops`,
    );
  };

  /** Presses a wizard button through whatever page currently holds it. */
  const pressViaPages = async (
    rider: ActivityHelper,
    reply: ChatMessageDto,
    target: string,
  ): Promise<ChatMessageDto> => {
    const found = await findButtonAcrossPages(rider, reply, target);
    return wizardStep(rider, found.reply, () =>
      press(rider, found.button.callbackData),
    );
  };

  /** Sends a text as the rider; the plugin reply is persisted inline. */
  const sendText = async (
    rider: ActivityHelper,
    content: string,
  ): Promise<void> => {
    unwrap(
      await rider.sdk.chatControllerSendMessageV1({ body: { content } }),
      `POST /chat/messages (${content})`,
    );
  };

  /** Presses a wizard button as the rider. */
  const press = async (
    rider: ActivityHelper,
    callbackData: string,
  ): Promise<void> => {
    unwrap(
      await rider.sdk.chatControllerSubmitButtonCallbackV1({
        body: { callbackData },
      }),
      `POST /chat/button-callbacks (${callbackData})`,
    );
  };

  /**
   * The dynamic-answer ids the walk presses on the seeded steps (the
   * first active option covers any admin-added step).
   */
  type WizardFixture = {
    fromCityId: string;
    toCityId: string;
    slotOptionId: string;
    paxOptionId: string;
    colorOptionId: string;
    serviceId?: string;
  };

  /**
   * Presses through every dynamic step of the live sequence starting from
   * a reply that shows the first step screen, asserting each landing
   * screen in order (the next dynamic step, or services after the last).
   */
  const pressThroughDynamics = async (
    rider: ActivityHelper,
    reply: ChatMessageDto,
    fx: WizardFixture,
    seq: SequenceStep[],
  ): Promise<ChatMessageDto> => {
    const total = totalScreens(seq);
    for (let i = 0; i < seq.length; i += 1) {
      reply = await pressViaPages(
        rider,
        reply,
        `taxi:opt:${optionForStep(fx, seq[i]!)}`,
      );
      const landed = i + 1 < seq.length ? 4 + i : screenOfServices(seq);
      expect(reply.content).toContain(`Step ${landed}/${total}`);
    }
    return reply;
  };

  /**
   * Drives one rider from a fresh `/taxi` through from → to → the dynamic
   * steps via `taxi:opt:` and returns the last screen's reply.
   */
  const walkWizardTo = async (
    rider: ActivityHelper,
    fx: WizardFixture,
    seq: SequenceStep[],
  ): Promise<ChatMessageDto> => {
    const total = totalScreens(seq);
    let reply = await wizardStep(rider, null, () => sendText(rider, '/taxi'));
    expect(reply.content).toContain(`Step 1/${total}`);

    // Every selection goes through the page walker: dictionaries longer
    // than one page hide later options behind «Далее» (design D4).
    reply = await pressViaPages(rider, reply, `taxi:from:${fx.fromCityId}`);
    expect(reply.content).toContain(`Step 2/${total}`);

    reply = await pressViaPages(rider, reply, `taxi:to:${fx.toCityId}`);
    expect(reply.content).toContain(`Step 3/${total}`);

    return pressThroughDynamics(rider, reply, fx, seq);
  };

  /**
   * Drives one rider through wizard screens 1..(total−2) (from → to → the
   * dynamic steps via `taxi:opt:` → optional service) and returns the
   * services step reply, so callers decide how the «Готово» press plays
   * out — an unpriced route refuses right at the confirmation screen
   * (renderConfirmation), before any «Подтвердить» button exists.
   */
  const driveToServices = async (
    rider: ActivityHelper,
    fx: WizardFixture,
  ): Promise<ChatMessageDto> => {
    const seq = await loadDynamicSequence(adminA.sdk);
    // The seeded system/color steps must be live; any admin-added active
    // step shifts the numbering, so the walk follows the sequence order.
    expect(seq.some((item) => item.step.systemKey === 'SLOT')).toBe(true);
    expect(seq.some((item) => item.step.systemKey === 'PAX')).toBe(true);
    expect(seq.some((item) => item.step.affectsCarMatching)).toBe(true);

    let reply = await walkWizardTo(rider, fx, seq);
    if (fx.serviceId) {
      // The fixture service may live on a later page; the toggle re-renders
      // that page with the ✓ marker (its payload carries the current page).
      reply = await pressViaPages(rider, reply, `taxi:svc:${fx.serviceId}`);
      expect(reply.content).toContain(
        `Step ${screenOfServices(seq)}/${totalScreens(seq)}`,
      );
      const marked = await findButtonAcrossPages(
        rider,
        reply,
        `taxi:svc:${fx.serviceId}`,
      );
      expect(marked.button.title.startsWith('✓ ')).toBe(true);
      return marked.reply;
    }
    return reply;
  };

  /** Presses «Готово» and returns the confirmation screen (priced routes). */
  const finishToConfirmation = async (
    rider: ActivityHelper,
    servicesReply: ChatMessageDto,
  ): Promise<ChatMessageDto> => {
    const seq = await loadDynamicSequence(adminA.sdk);
    const total = totalScreens(seq);
    const reply = await wizardStep(rider, servicesReply, () =>
      press(rider, 'taxi:done'),
    );
    expect(reply.content).toContain(`Step ${total}/${total}`);
    expect(buttonOf(reply, 'taxi:confirm')).toBeDefined();
    // Navigation screens carry the automatic main-menu button as the last
    // button, inside the 12-button cap.
    expect(reply.buttons?.at(-1)).toEqual(MENU_BACK_EN);
    expect(reply.buttons?.length ?? 0).toBeLessThanOrEqual(12);
    return reply;
  };

  /* ------------------------------- SSE helpers ------------------------------ */

  /**
   * Waits for an SSE event matching `predicate` among the events received
   * after `fromIndex`. Returns the event plus the index to continue from,
   * or null when nothing matched within `timeoutMs`.
   */
  const waitForSseEvent = async (
    events: ChatStreamEventDto[],
    fromIndex: number,
    predicate: (event: ChatStreamEventDto) => boolean,
    description: string,
    timeoutMs = 10_000,
  ): Promise<{ event: ChatStreamEventDto; nextIndex: number } | null> => {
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
        return null;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };

  /**
   * The SSE subscription is asynchronous: events published before the
   * server attaches the stream subscriber are simply missed. Sends probe
   * texts until one echoes back through the stream — the first echo proves
   * the connection is live, so the step assertions below never race it.
   * Returns the index after the echoed probe event.
   */
  const ensureSseLive = async (
    events: ChatStreamEventDto[],
  ): Promise<number> => {
    let fromIndex = 0;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const probe = `sse-probe-${attempt}`;
      unwrap(
        await riderA.sdk.chatControllerSendMessageV1({
          body: { content: probe },
        }),
        `POST /chat/messages (sse probe ${attempt})`,
      );
      const hit = await waitForSseEvent(
        events,
        fromIndex,
        (event) => event.senderRole === 'USER' && event.content === probe,
        `sse probe ${probe}`,
        2_000,
      );
      if (hit) {
        return hit.nextIndex;
      }
      fromIndex = events.length;
    }
    throw new Error('the SSE stream never became live (no probe echo)');
  };

  /* --------------------------------- tests ---------------------------------- */

  it('delivers wizard steps through the SSE stream and the message history', async () => {
    const seq = await loadDynamicSequence(adminA.sdk);
    const total = totalScreens(seq);

    const events: ChatStreamEventDto[] = [];
    const subscription = riderA
      .sse<ChatStreamEventDto>({ url: '/api/v1/chat/stream' })
      .subscribe((event) => events.push(event));

    let reply: ChatMessageDto;
    try {
      const fromIndex = await ensureSseLive(events);

      reply = await wizardStep(riderA, null, () => sendText(riderA, '/taxi'));
      expect(reply.content).toContain(`Step 1/${total}`);

      // List steps are paginated at 7 items per page: the 7 city buttons +
      // «Далее» + «Отмена» + the automatic menu button stay within 12.
      const activeCities = unwrap(
        await adminA.sdk.taxiCatalogControllerListCitiesV1({}),
        'GET /taxi/cities',
      ).cities.filter((city) => city.isActive);
      expect(activeCities.length).toBeGreaterThan(7);
      const pageOneFrom = (reply.buttons ?? []).filter((button) =>
        button.callbackData.startsWith('taxi:from:'),
      );
      expect(pageOneFrom).toHaveLength(7);
      expect(buttonOf(reply, 'taxi:page:2')).toBeDefined();
      expect(reply.buttons?.at(-1)).toEqual(MENU_BACK_EN);
      expect(reply.buttons?.length ?? 0).toBeLessThanOrEqual(12);

      // Paging edits the same wizard row and keeps at most 7 items per page.
      const pageTwo = await wizardStep(riderA, reply, () =>
        press(riderA, 'taxi:page:2'),
      );
      expect(pageTwo.id).toBe(reply.id);
      const pageTwoFrom = (pageTwo.buttons ?? []).filter((button) =>
        button.callbackData.startsWith('taxi:from:'),
      );
      expect(pageTwoFrom).toHaveLength(Math.min(7, activeCities.length - 7));
      expect(buttonOf(pageTwo, 'taxi:page:1')).toBeDefined();
      expect(pageTwo.buttons?.at(-1)).toEqual(MENU_BACK_EN);
      reply = await wizardStep(riderA, pageTwo, () =>
        press(riderA, 'taxi:page:1'),
      );
      expect(reply.id).toBe(pageTwo.id);
      expect(reply.content).toContain(`Step 1/${total}`);

      const stepOne = await waitForSseEvent(
        events,
        fromIndex,
        (event) =>
          event.senderRole === 'BOT' &&
          event.content.includes(`Step 1/${total}`),
        'bot step 1',
      );
      expect(stepOne).not.toBeNull();
      expect(stepOne!.event.content).toContain('Where do you leave from?');

      reply = await pressViaPages(riderA, reply, `taxi:from:${cityA.id}`);
      expect(reply.content).toContain(`Step 2/${total}`);

      const stepTwo = await waitForSseEvent(
        events,
        stepOne!.nextIndex,
        (event) =>
          event.senderRole === 'BOT' &&
          event.content.includes(`Step 2/${total}`),
        'bot step 2',
      );
      expect(stepTwo).not.toBeNull();
      // The streamed step carries destination buttons and stays within the
      // platform cap (design D4); the menu button is always last.
      expect(stepTwo!.event.buttons?.length ?? 0).toBeLessThanOrEqual(12);
      expect(stepTwo!.event.buttons?.at(-1)).toEqual(MENU_BACK_EN);
      expect(
        (stepTwo!.event.buttons ?? []).some((button) =>
          matchesPayload(button, 'taxi:to'),
        ),
      ).toBe(true);
      // The step arrived as an EDIT of the wizard row, not a new message
      // (chat-message-editing): same row id, edit flag set.
      expect(stepTwo!.event.edited).toBe(true);
      expect(stepTwo!.event.messageId).toBe(stepOne!.event.messageId);
    } finally {
      subscription.unsubscribe();
    }

    // The same steps are persisted, but navigation EDITED the single
    // wizard row in place: one bot wizard screen remains, already showing
    // the final step (chat-message-editing).
    const history = unwrap(
      await riderA.sdk.chatControllerGetMessagesV1({}),
      'GET /chat/messages',
    );
    const wizardScreens = history.filter(
      (message) =>
        message.senderRole === 'BOT' && /Step \d+\/\d+/.test(message.content),
    );
    expect(wizardScreens.length).toBe(1);
    expect(wizardScreens[0]!.id).toBe(reply.id);
    expect(wizardScreens[0]!.content).toContain(`Step 2/${total}`);
    expect(wizardScreens[0]!.content).not.toContain(`Step 1/${total}`);

    // Cleanup: leave no draft for the next test.
    const cancelReply = await wizardStep(riderA, reply, () =>
      press(riderA, 'taxi:cancel'),
    );
    expect(cancelReply.content).toBe(CANCELLED_TEXT);
  }, 30_000);

  it('edits the wizard screen in place across transitions (chat-message-editing)', async () => {
    const seq = await loadDynamicSequence(adminA.sdk);
    const total = totalScreens(seq);
    const slotNo = screenOfSystemKey(seq, 'SLOT');
    expect(slotNo).toBeGreaterThan(2);

    const events: ChatStreamEventDto[] = [];
    const subscription = riderA
      .sse<ChatStreamEventDto>({ url: '/api/v1/chat/stream' })
      .subscribe((event) => events.push(event));

    /** BOT rows currently in the rider's history. */
    const botCount = async (): Promise<number> => {
      const history = unwrap(
        await riderA.sdk.chatControllerGetMessagesV1({}),
        'GET /chat/messages',
      );
      return history.filter((message) => message.senderRole === 'BOT').length;
    };

    try {
      const fromIndex = await ensureSseLive(events);
      const baseBotCount = await botCount();

      let reply = await wizardStep(riderA, null, () =>
        sendText(riderA, '/taxi'),
      );
      expect(reply.content).toContain(`Step 1/${total}`);

      // From → to → first dynamic step: every navigation press EDITs the
      // same bot row, so the history still holds exactly one wizard screen.
      reply = await pressViaPages(riderA, reply, `taxi:from:${cityA.id}`);
      expect(reply.content).toContain(`Step 2/${total}`);
      reply = await pressViaPages(riderA, reply, `taxi:to:${cityB.id}`);
      expect(reply.content).toContain(`Step ${slotNo}/${total}`);
      expect(await botCount()).toBe(baseBotCount + 1);

      // The SSE stream carries the in-place edit of the current screen.
      const editEvent = await waitForSseEvent(
        events,
        fromIndex,
        (event) =>
          event.senderRole === 'BOT' &&
          event.edited === true &&
          event.messageId === reply.id &&
          event.content.includes(`Step ${slotNo}/${total}`),
        'edited wizard screen (first dynamic step)',
      );
      expect(editEvent).not.toBeNull();
      expect(editEvent!.event.messageId).toBe(reply.id);

      // Design D12: callback payloads stay within Telegram's 64-byte
      // callback_data budget — including the dynamic option buttons
      // (`taxi:opt:<cuid>`), so the Telegram bridge applies the same edit
      // without dropping the keyboard.
      for (const button of reply.buttons ?? []) {
        expect(
          Buffer.byteLength(button.callbackData, 'utf8'),
        ).toBeLessThanOrEqual(64);
      }

      // «Отмена» is terminal: a NEW bot message, not another edit.
      const cancelReply = await wizardStep(riderA, reply, () =>
        press(riderA, 'taxi:cancel'),
      );
      expect(cancelReply.content).toBe(CANCELLED_TEXT);
      expect(await botCount()).toBe(baseBotCount + 2);
      expect(cancelReply.id).not.toBe(reply.id);
    } finally {
      subscription.unsubscribe();
    }
  }, 30_000);

  it('resumes a half-finished draft, hides the picked city and starts fresh after cancel', async () => {
    const seq = await loadDynamicSequence(adminA.sdk);
    const total = totalScreens(seq);

    let reply = await wizardStep(riderA, null, () => sendText(riderA, '/taxi'));
    expect(reply.content).toContain(`Step 1/${total}`);

    reply = await pressViaPages(riderA, reply, `taxi:from:${cityA.id}`);
    expect(reply.content).toContain(`Step 2/${total}`);

    // Another /taxi resumes exactly at the saved step (task 5.1).
    reply = await wizardStep(riderA, reply, () => sendText(riderA, '/taxi'));
    expect(reply.content).toContain(`Step 2/${total}`);

    // The picked city is not offered as a destination — on any page.
    await expect(
      findButtonAcrossPages(riderA, reply, `taxi:to:${cityA.id}`),
    ).rejects.toThrow(/unreachable/);

    // Other cities stay reachable, proving the walk itself works.
    const cityBHit = await findButtonAcrossPages(
      riderA,
      reply,
      `taxi:to:${cityB.id}`,
    );
    expect(cityBHit.button.callbackData.startsWith('taxi:to:')).toBe(true);

    reply = await wizardStep(riderA, cityBHit.reply, () =>
      press(riderA, 'taxi:cancel'),
    );
    expect(reply.content).toBe(CANCELLED_TEXT);

    // After cancel the wizard starts from scratch.
    reply = await wizardStep(riderA, reply, () => sendText(riderA, '/taxi'));
    expect(reply.content).toContain(`Step 1/${total}`);

    reply = await wizardStep(riderA, reply, () => press(riderA, 'taxi:cancel'));
    expect(reply.content).toBe(CANCELLED_TEXT);
  }, 30_000);

  it('walks back to the first step, re-picks the route and refills the draft (design D13)', async () => {
    const cities = unwrap(
      await adminA.sdk.taxiCatalogControllerListCitiesV1({}),
      'GET /taxi/cities',
    );
    const moscow = cities.cities.find((city) => city.name === 'Москва');
    expect(moscow).toBeDefined();

    // Seeded dynamic steps are read-only fixtures: the departure time and
    // the passenger count come from the system steps' options.
    const seq = await loadDynamicSequence(adminA.sdk);
    const total = totalScreens(seq);
    const fx: WizardFixture = {
      fromCityId: cityA.id,
      toCityId: cityB.id,
      slotOptionId: '',
      paxOptionId: '',
      colorOptionId: '',
    };
    const slotStep = seq.find((item) => item.step.systemKey === 'SLOT');
    expect(slotStep).toBeDefined();
    const noon = slotStep!.options.find((option) => option.label === '12:00');
    expect(noon).toBeDefined();
    fx.slotOptionId = noon!.id;
    const paxStep = seq.find((item) => item.step.systemKey === 'PAX');
    expect(paxStep).toBeDefined();
    const twoPassengers = paxStep!.options.find((option) => option.value === 2);
    expect(twoPassengers).toBeDefined();
    fx.paxOptionId = twoPassengers!.id;
    const colorStep = seq.find((item) => item.step.affectsCarMatching);
    expect(colorStep).toBeDefined();
    const colorOption = colorStep!.options[0];
    expect(colorOption).toBeDefined();
    fx.colorOptionId = colorOption!.id;

    // A distinct price for the NEW pair — the confirmation must show it,
    // proving the refill used the re-picked route, not the stale one.
    unwrap(
      await adminA.sdk.taxiPriceMatrixControllerSetPairPriceV1({
        path: { fromCityId: moscow!.id, toCityId: cityB.id },
        body: { price: 7000 },
      }),
      'PUT /taxi/price-matrix (back-nav route)',
    );

    const services = await driveToServices(riderA, fx);
    expect(services.content).toContain(
      `Step ${screenOfServices(seq)}/${total}`,
    );
    // Page 1 of a step ≥ 2 renders «Назад» as the step rollback (D13), and
    // every step screen closes with the automatic main-menu button.
    expect(buttonOf(services, 'taxi:back')).toBeDefined();
    expect(services.buttons?.at(-1)).toEqual(MENU_BACK_EN);
    expect(services.buttons?.length ?? 0).toBeLessThanOrEqual(12);
    const wizardRowId = services.id;

    /** Wizard screens (/Step \d+\/\d+/) currently in the rider's history. */
    const countWizardScreens = async (): Promise<number> => {
      const history = unwrap(
        await riderA.sdk.chatControllerGetMessagesV1({}),
        'GET /chat/messages',
      );
      return history.filter(
        (message) =>
          message.senderRole === 'BOT' && /Step \d+\/\d+/.test(message.content),
      ).length;
    };
    const screensBefore = await countWizardScreens();

    // «Назад» walks the same row back step by step (in-place edits): the
    // services step rolls back through every dynamic step in reverse
    // sequence order → destination → departure, resetting each answer.
    let reply = services;
    for (let i = 0; i < seq.length; i += 1) {
      reply = await wizardStep(riderA, reply, () => press(riderA, 'taxi:back'));
      // The rollback lands on the step at sequence index seq.length−1−i.
      expect(reply.content).toContain(
        `Step ${3 + seq.length - 1 - i}/${total}`,
      );
      expect(reply.id).toBe(wizardRowId);
    }

    reply = await wizardStep(riderA, reply, () => press(riderA, 'taxi:back'));
    expect(reply.content).toContain(`Step 2/${total}`);
    expect(reply.id).toBe(wizardRowId);

    reply = await wizardStep(riderA, reply, () => press(riderA, 'taxi:back'));
    expect(reply.content).toContain(`Step 1/${total}`);
    expect(reply.id).toBe(wizardRowId);
    // Step 1 renders no «Назад» (design D13).
    expect(buttonOf(reply, 'taxi:back')).toBeUndefined();

    // Re-picking the departure resets the lower-priority draft fields (the
    // destination and every dynamic answer): the refill collects them anew
    // and the summary proves it below.
    reply = await pressViaPages(riderA, reply, `taxi:from:${moscow!.id}`);
    expect(reply.content).toContain(`Step 2/${total}`);
    expect(reply.id).toBe(wizardRowId);

    reply = await pressViaPages(riderA, reply, `taxi:to:${cityB.id}`);
    expect(reply.content).toContain(`Step 3/${total}`);

    reply = await pressThroughDynamics(riderA, reply, fx, seq);

    const confirmation = await wizardStep(riderA, reply, () =>
      press(riderA, 'taxi:done'),
    );
    expect(confirmation.id).toBe(wizardRowId);
    expect(confirmation.content).toContain('Route: Москва');
    expect(confirmation.content).toContain(cityB.name);
    // The old departure is gone from the summary — the reset worked.
    expect(confirmation.content).not.toContain(cityA.name);
    // The pair price is the NEW route's, not the stale A↔B one.
    expect(confirmation.content).toContain('Base price: 7000 ₽');
    expect(confirmation.content).toContain('Total: 7000 ₽');

    // Back navigation and the refill never created a new wizard row.
    expect(await countWizardScreens()).toBe(screensBefore);

    // Cleanup: delete the refilled draft.
    const cancelReply = await wizardStep(riderA, confirmation, () =>
      press(riderA, 'taxi:cancel'),
    );
    expect(cancelReply.content).toBe(CANCELLED_TEXT);
  }, 45_000);

  it('refuses an unpriced route at the confirmation screen and keeps the draft', async () => {
    // A city whose pair with the seeded Москва has no matrix row (the suite
    // never sets prices for it).
    const noPriceCity = unwrap(
      await adminA.sdk.taxiCatalogControllerCreateCityV1({
        body: { name: `e2e-Без-цены-${admin.randomSha7}`, distanceKm: 333 },
      }),
      'POST /taxi/cities (no price)',
    );
    createdCityIds.push(noPriceCity.id);

    const cities = unwrap(
      await adminA.sdk.taxiCatalogControllerListCitiesV1({}),
      'GET /taxi/cities',
    );
    const moscow = cities.cities.find((city) => city.name === 'Москва');
    expect(moscow).toBeDefined();

    const seq = await loadDynamicSequence(adminA.sdk);
    const slotStep = seq.find((item) => item.step.systemKey === 'SLOT');
    expect(slotStep).toBeDefined();
    const noon = slotStep!.options.find((option) => option.label === '12:00');
    expect(noon).toBeDefined();
    const paxStep = seq.find((item) => item.step.systemKey === 'PAX');
    expect(paxStep).toBeDefined();
    const twoPassengers = paxStep!.options.find((option) => option.value === 2);
    expect(twoPassengers).toBeDefined();
    const colorStep = seq.find((item) => item.step.affectsCarMatching);
    expect(colorStep).toBeDefined();
    const colorOption = colorStep!.options[0];
    expect(colorOption).toBeDefined();

    // The refusal fires as soon as the route reaches the confirmation
    // screen: «Готово» renders it through renderConfirmation, which refuses
    // before any «Подтвердить» button exists.
    const services = await driveToServices(riderA, {
      fromCityId: noPriceCity.id,
      toCityId: moscow!.id,
      slotOptionId: noon!.id,
      paxOptionId: twoPassengers!.id,
      colorOptionId: colorOption!.id,
    });

    let reply = await wizardStep(riderA, services, () =>
      press(riderA, 'taxi:done'),
    );
    expect(reply.content).toBe(NO_PRICE_TEXT);
    expect(reply.buttons ?? null).toBeNull();

    // The draft is kept: /taxi resumes at the confirmation step and the
    // refusal repeats; the literal «Подтвердить» press refuses too.
    reply = await wizardStep(riderA, reply, () => sendText(riderA, '/taxi'));
    expect(reply.content).toBe(NO_PRICE_TEXT);
    reply = await wizardStep(riderA, reply, () =>
      press(riderA, 'taxi:confirm'),
    );
    expect(reply.content).toBe(NO_PRICE_TEXT);

    // No NEW order reached the admin list for this rider.
    const orders = unwrap(
      await adminA.sdk.taxiOrdersControllerListV1({}),
      'GET /taxi/orders (refusal)',
    );
    expect(
      orders.orders.some((order) => order.passengerEmail === riderAEmail),
    ).toBe(false);

    // Cleanup: delete the kept draft.
    reply = await wizardStep(riderA, reply, () => press(riderA, 'taxi:cancel'));
    expect(reply.content).toBe(CANCELLED_TEXT);
  }, 45_000);

  it('assigns by color and feature, refuses busy and color-mismatched routes and frees via COMPLETED', async () => {
    // The route price (cascades away with the cities in teardown).
    unwrap(
      await adminA.sdk.taxiPriceMatrixControllerSetPairPriceV1({
        path: { fromCityId: cityA.id, toCityId: cityB.id },
        body: { price: 5000 },
      }),
      'PUT /taxi/price-matrix (wizard route)',
    );

    // Wizard fixtures: car-feature service, driver + one white 4-seat car.
    const service = unwrap(
      await adminA.sdk.taxiCatalogControllerCreateServiceV1({
        body: {
          name: `e2e-Кресло-${admin.randomSha7}`,
          surcharge: 150,
          isCarFeature: true,
        },
      }),
      'POST /taxi/services (wizard)',
    );
    createdServiceIds.push(service.id);

    const driver = unwrap(
      await adminA.sdk.taxiCatalogControllerCreateDriverV1({
        body: {
          fullName: `e2e-Шофёр-${admin.randomSha7}`,
          phone: '+7-900-333-33-33',
        },
      }),
      'POST /taxi/drivers (wizard)',
    );
    createdDriverIds.push(driver.id);

    const plate = `Е${admin.randomSha7.toUpperCase()}55`;
    const car = unwrap(
      await adminA.sdk.taxiCatalogControllerCreateCarV1({
        path: { driverId: driver.id },
        body: {
          model: 'e2e-Volkswagen Multivan',
          plate,
          seats: 4,
          color: 'белый',
          featureServiceIds: [service.id],
        },
      }),
      'POST /taxi/drivers/:id/cars (wizard)',
    );

    // The wizard's dynamic answers (seeded steps, read-only).
    const seq = await loadDynamicSequence(adminA.sdk);
    const total = totalScreens(seq);
    const slotStep = seq.find((item) => item.step.systemKey === 'SLOT');
    expect(slotStep).toBeDefined();
    const slotOption = slotStep!.options.find(
      (option) => option.label === '16:00',
    );
    expect(slotOption).toBeDefined();
    const paxStep = seq.find((item) => item.step.systemKey === 'PAX');
    expect(paxStep).toBeDefined();
    const twoPassengers = paxStep!.options.find((option) => option.value === 2);
    expect(twoPassengers).toBeDefined();
    const colorStep = seq.find((item) => item.step.affectsCarMatching);
    expect(colorStep).toBeDefined();
    const whiteOption = colorStep!.options.find(
      (option) => option.label === 'белый',
    );
    expect(whiteOption).toBeDefined();
    const blackOption = colorStep!.options.find(
      (option) => option.label === 'чёрный',
    );
    expect(blackOption).toBeDefined();

    // Rider C asks for BLACK while the only car is a free white one: the
    // color filter refuses with the draft kept (no black car exists).
    const confirmationC = await finishToConfirmation(
      riderC,
      await driveToServices(riderC, {
        fromCityId: cityA.id,
        toCityId: cityB.id,
        slotOptionId: slotOption!.id,
        paxOptionId: twoPassengers!.id,
        colorOptionId: blackOption!.id,
      }),
    );
    let replyC = await wizardStep(riderC, confirmationC, () =>
      press(riderC, 'taxi:confirm'),
    );
    expect(replyC.content).toBe(NO_CAR_TEXT);

    // Rider A asks for white with the feature: the only free car is
    // assigned.
    const confirmationA = await finishToConfirmation(
      riderA,
      await driveToServices(riderA, {
        fromCityId: cityA.id,
        toCityId: cityB.id,
        slotOptionId: slotOption!.id,
        paxOptionId: twoPassengers!.id,
        colorOptionId: whiteOption!.id,
        serviceId: service.id,
      }),
    );
    const first = await wizardStep(riderA, confirmationA, () =>
      press(riderA, 'taxi:confirm'),
    );
    // Order ids are cuids, so the shortened suffix is base36.
    expect(first.content).toMatch(/Order #[0-9A-Z]{6} submitted!/);
    expect(first.content).toContain(car.model);
    expect(first.content).toContain(plate);
    expect(first.content).toContain(driver.fullName);

    const listed = unwrap(
      await adminA.sdk.taxiOrdersControllerListV1({}),
      'GET /taxi/orders (first)',
    );
    const firstOrder = listed.orders.find(
      (order) => order.passengerEmail === riderAEmail,
    );
    expect(firstOrder).toBeDefined();
    expect(firstOrder!.status).toBe('NEW');
    expect(firstOrder!.departureSlotLabel).toBe(slotOption!.label);
    expect(firstOrder!.passengerCount).toBe(2);
    expect(firstOrder!.services).toEqual([
      { id: service.id, name: service.name, surcharge: 150 },
    ]);
    expect(firstOrder!.priceBase).toBe(5000);
    expect(firstOrder!.priceTotal).toBe(5150);
    expect(firstOrder!.carSnapshot).toEqual({
      driverName: driver.fullName,
      model: car.model,
      plate,
      color: 'белый',
    });

    // Rider B asks for the same feature-constrained white car: it is busy
    // now, so the confirmation is refused with the draft kept.
    const confirmationB = await finishToConfirmation(
      riderB,
      await driveToServices(riderB, {
        fromCityId: cityA.id,
        toCityId: cityB.id,
        slotOptionId: slotOption!.id,
        paxOptionId: twoPassengers!.id,
        colorOptionId: whiteOption!.id,
        serviceId: service.id,
      }),
    );
    let replyB = await wizardStep(riderB, confirmationB, () =>
      press(riderB, 'taxi:confirm'),
    );
    expect(replyB.content).toBe(NO_CAR_TEXT);

    replyB = await wizardStep(riderB, replyB, () => sendText(riderB, '/taxi'));
    expect(replyB.content).toContain(`Step ${total}/${total}`);

    const during = unwrap(
      await adminA.sdk.taxiOrdersControllerListV1({}),
      'GET /taxi/orders (busy)',
    );
    expect(
      during.orders.some((order) => order.passengerEmail === riderBEmail),
    ).toBe(false);

    // Completing A's order frees the car (busy/free cycle, design D11).
    const completed = unwrap(
      await adminA.sdk.taxiOrdersControllerUpdateStatusV1({
        path: { id: firstOrder!.id },
        body: { status: 'COMPLETED' },
      }),
      'PATCH /taxi/orders/:id (COMPLETED)',
    );
    expect(completed.status).toBe('COMPLETED');

    // B's draft still sits at the confirmation step: the repeated press
    // succeeds now and receives the same, just-freed car.
    const retried = await wizardStep(riderB, replyB, () =>
      press(riderB, 'taxi:confirm'),
    );
    expect(retried.content).toMatch(/Order #[0-9A-Z]{6} submitted!/);
    expect(retried.content).toContain(plate);

    // The admin then adds the missing black car: rider C's kept draft
    // (color «чёрный», no feature requirement) now matches it — the second
    // press succeeds with the black car even though the white one is busy
    // again under B's NEW order.
    const blackCar = unwrap(
      await adminA.sdk.taxiCatalogControllerCreateCarV1({
        path: { driverId: driver.id },
        body: {
          model: 'e2e-Kia Carnival',
          plate: `Е${admin.randomSha7.toUpperCase()}56`,
          seats: 4,
          color: 'чёрный',
        },
      }),
      'POST /taxi/drivers/:id/cars (black)',
    );

    const retriedC = await wizardStep(riderC, replyC, () =>
      press(riderC, 'taxi:confirm'),
    );
    expect(retriedC.content).toMatch(/Order #[0-9A-Z]{6} submitted!/);
    expect(retriedC.content).toContain(blackCar.plate);

    const after = unwrap(
      await adminA.sdk.taxiOrdersControllerListV1({}),
      'GET /taxi/orders (retries)',
    );
    const secondOrder = after.orders.find(
      (order) => order.passengerEmail === riderBEmail,
    );
    expect(secondOrder).toBeDefined();
    expect(secondOrder!.status).toBe('NEW');
    expect(secondOrder!.priceBase).toBe(5000);
    expect(secondOrder!.priceTotal).toBe(5150);
    expect(secondOrder!.carSnapshot?.plate).toBe(plate);
    const colorOrder = after.orders.find(
      (order) => order.passengerEmail === riderCEmail,
    );
    expect(colorOrder).toBeDefined();
    expect(colorOrder!.carSnapshot?.plate).toBe(blackCar.plate);
    expect(colorOrder!.carSnapshot?.color).toBe('чёрный');
  }, 90_000);
});
