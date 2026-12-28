import { Injectable, Logger } from '@nestjs/common';
import type { KeyboardButtonDto } from '../../../crud/dto/keyboard.dto.js';
import { TaxiPriceMatrixService } from '../../../crud/services/taxi-price-matrix.service.js';
import type {
  Language,
  TaxiCity,
  TaxiDynamicOption,
  TaxiOrder,
  User,
} from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { normalizeLanguage } from '../../../utils/language.js';
import {
  BotPlugin,
  BotPluginContext,
  BotPluginMenuEntry,
  BotPluginReply,
  BotPluginSourceKind,
} from '../bot-plugin.interface.js';
import { TaxiCarAssignmentService } from './taxi-car-assignment.service.js';

/** Command that starts (or resumes) the taxi wizard (case-insensitive). */
const TRIGGER = '/taxi';

/** Namespace of every taxi wizard button payload (design D4). */
const CALLBACK_PREFIX = 'taxi:';

/**
 * Cursor keys of the wizard (design D2): the two fixed dictionary steps,
 * the dynamic steps (`dyn:<stepId>`) and the services/confirmation screens.
 * The draft row stores this key verbatim; the position in the wizard's
 * sequence is computed from the active dynamic steps on every render.
 */
type DraftStep = 'from' | 'to' | 'svc' | 'confirm' | `dyn:${string}`;

/**
 * Dictionary items per page on the wizard's list steps (design D4). Sized so
 * the worst page — 7 items + back + next + done + cancel + the automatic
 * «Back to main menu» button — is exactly MAX_BUTTONS: a dictionary of any
 * size renders without tripping buttonsSchema, which the dispatcher would
 * otherwise swallow silently (step reply dropped, the user sees nothing
 * after the press).
 */
const PAGE_SIZE = 7;

/**
 * One dynamic-step answer stored on the draft (design D2). `stepTitle` and
 * `optionLabel` are admin content copied at pick time, so the draft (and the
 * order snapshot) stay readable even after the step is renamed or deleted.
 */
interface DynamicChoice {
  stepId: string;
  stepTitle: string;
  optionId: string;
  optionLabel: string;
}

/**
 * User-facing strings of the wizard, keyed by the user's active language
 * (design D4, same pattern as SettingsPlugin). Placeholders in curly braces
 * are filled by `fill`; the «Шаг N/M» numbering rides in `{n}/{m}` and is
 * computed from the active sequence on every render (spec «Реплики
 * визарда»). Dynamic step titles and option labels are admin content and
 * render verbatim on every language.
 */
const TEXTS: Record<
  Language,
  {
    noCities: string;
    from: string;
    to: string;
    toUnavailable: string;
    stepPrefix: string;
    svc: string;
    svcDone: string;
    confirm: string;
    confirmBtn: string;
    cancelBtn: string;
    backBtn: string;
    nextBtn: string;
    pageOf: string;
    confirmDetails: string;
    confirmServicesNone: string;
    success: string;
    noPrice: string;
    noCar: string;
    cancelled: string;
    inactive: string;
  }
> = {
  en: {
    noCities: 'No routes available: there are no active cities yet.',
    from: 'Step {n}/{m}: Where do you leave from?',
    to: 'Step {n}/{m}: Where are you heading?',
    toUnavailable: 'No destination city can be chosen right now.',
    stepPrefix: 'Step {n}/{m}: ',
    svc: 'Step {n}/{m}: Extra services (optional):',
    svcDone: 'Done',
    confirm: 'Step {n}/{m}: Confirmation',
    confirmBtn: 'Confirm',
    cancelBtn: 'Cancel',
    backBtn: 'Back',
    nextBtn: 'Next',
    pageOf: 'page {page} of {pages}',
    confirmDetails:
      'Route: {from} → {to}\n{dynamic}\nServices: {services}\n' +
      'Base price: {base} ₽\nTotal: {total} ₽',
    confirmServicesNone: '—',
    success:
      'Order #{id} submitted! Total: {total} ₽\nCar: {car}, {plate}' +
      '{colorSuffix}\nDriver: {driver}',
    noPrice: 'No price is set for this route yet. Start over: send /taxi.',
    noCar:
      'There is no free car matching your request (seats, equipment or ' +
      'color) right now. Change the request via /taxi or try again later ' +
      '— your draft is kept.',
    cancelled: 'The taxi wizard is cancelled, the draft is deleted.',
    inactive:
      'The taxi wizard is not active or the button is stale. ' +
      'Send /taxi to start over.',
  },
  ru: {
    noCities: 'Маршруты недоступны: пока нет активных населённых пунктов.',
    from: 'Шаг {n}/{m}: Откуда едем?',
    to: 'Шаг {n}/{m}: Куда едем?',
    toUnavailable: 'Сейчас нечего выбрать пунктом назначения.',
    stepPrefix: 'Шаг {n}/{m}: ',
    svc: 'Шаг {n}/{m}: Доп. услуги (по желанию):',
    svcDone: 'Готово',
    confirm: 'Шаг {n}/{m}: Подтверждение',
    confirmBtn: 'Подтвердить',
    cancelBtn: 'Отмена',
    backBtn: 'Назад',
    nextBtn: 'Далее',
    pageOf: 'страница {page} из {pages}',
    confirmDetails:
      'Маршрут: {from} → {to}\n{dynamic}\nУслуги: {services}\n' +
      'Базовая цена: {base} ₽\nИтого: {total} ₽',
    confirmServicesNone: '—',
    success:
      'Заказ №{id} оформлен! Итого: {total} ₽\nМашина: {car}, {plate}' +
      '{colorSuffix}\nВодитель: {driver}',
    noPrice:
      'Для выбранного маршрута пока не задана цена. Начните заново: /taxi.',
    noCar:
      'Сейчас нет свободной машины под ваш запрос (вместимость, ' +
      'оснащение или цвет). Измените запрос через /taxi или повторите ' +
      'позже — черновик сохранён.',
    cancelled: 'Визард такси отменён, черновик удалён.',
    inactive:
      'Визард такси неактивен или кнопка устарела. Отправьте /taxi, ' +
      'чтобы начать заново.',
  },
};

/** Marker prefixed to the button of a selected extra service. */
const SELECTED_MARKER = '✓ ';

/** Fills `{placeholder}` occurrences with the given values. */
function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? values[key] : match,
  );
}

/** Draft's `serviceIds` JSON as a plain string array. */
function draftServiceIds(draft: TaxiOrder): string[] {
  return Array.isArray(draft.serviceIds) ? (draft.serviceIds as string[]) : [];
}

/** Draft's `dynamicChoices` JSON as the plain choice list (design D2). */
function draftChoices(draft: TaxiOrder): DynamicChoice[] {
  return Array.isArray(draft.dynamicChoices)
    ? (draft.dynamicChoices as unknown as DynamicChoice[])
    : [];
}

/** Payload page number sanitized: anything invalid falls back to page 1. */
function parsePage(raw: string | undefined): number {
  const page = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(page) && page >= 1 ? page : 1;
}

/**
 * The taxi-order wizard (design D4): a state machine stored on the user's
 * single DRAFT TaxiOrder row, driven by `taxi:*` button payloads. The cursor
 * is the string `draftStep` key; the active sequence is
 * from → to → active dynamic steps → services → confirmation, recomputed on
 * every render so admin edits to the dynamic steps apply mid-flight.
 * Every outcome — including refusals — is returned as a BotPluginReply,
 * never thrown, so the dispatcher can persist it as a bot message.
 *
 * Navigation flows (step transitions, page navigation, service toggle,
 * «Готово» and the «Назад» step rollback) mark the reply with `editLast`
 * (design D12): the dispatcher rewrites the wizard's screen message in
 * place. Step and confirmation screens also carry `navigation: true` (design
 * D3) so the dispatcher appends the automatic «Back to main menu» button,
 * including on the `/taxi` entry (which stays a new message). Terminal
 * replies (success, noPrice/noCar refusals, stale-button refusal,
 * cancellation) stay bare strings without the flag.
 */
@Injectable()
export class TaxiPlugin implements BotPlugin {
  readonly name = 'taxi';
  readonly handlesCallbacks = true;

  readonly menu: BotPluginMenuEntry = {
    title: { en: 'Taxi', ru: 'Такси' },
    open: ({ user }) => this.handle({ user, content: TRIGGER, kind: 'TEXT' }),
  };

  private readonly logger = new Logger(TaxiPlugin.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly priceMatrix: TaxiPriceMatrixService,
    private readonly assignment: TaxiCarAssignmentService,
  ) {}

  canHandle(content: string, kind: BotPluginSourceKind): boolean {
    if (kind === 'BUTTON') {
      return content.startsWith(CALLBACK_PREFIX);
    }
    return content.trim().toLowerCase() === TRIGGER;
  }

  async handle(context: BotPluginContext): Promise<BotPluginReply> {
    const texts = TEXTS[normalizeLanguage(context.user.language) ?? 'en'];
    try {
      if (context.kind === 'TEXT') {
        return await this.handleStart(context.user, texts);
      }
      return await this.handleButton(context.user, context.content, texts);
    } catch (error) {
      // Plugins must never break the chat pipeline: any unexpected failure
      // (dictionary changed mid-flight, transient DB error) degrades to the
      // polite "wizard inactive" reply.
      this.logger.error(
        `[TaxiPlugin] failed to handle "${context.content}":`,
        error instanceof Error ? error.stack : String(error),
      );
      return texts.inactive;
    }
  }

  /* ------------------------------ /taxi command ------------------------------ */

  private async handleStart(
    user: User,
    texts: (typeof TEXTS)[Language],
  ): Promise<BotPluginReply> {
    const cities = await this.activeCities();
    if (cities.length === 0) {
      return texts.noCities;
    }
    const draft = await this.prisma.taxiOrder.findFirst({
      where: { userId: user.id, status: 'DRAFT' },
    });
    if (draft) {
      // Resume exactly where the user stopped; a step removed from the
      // active sequence re-anchors first (design D4).
      return this.renderStep(await this.reanchor(draft), user, texts);
    }
    const created = await this.prisma.taxiOrder.create({
      data: {
        userId: user.id,
        status: 'DRAFT',
        draftStep: 'from',
        serviceIds: [],
      },
    });
    return this.renderStep(created, user, texts);
  }

  /* ------------------------------- buttons ---------------------------------- */

  private async handleButton(
    user: User,
    payload: string,
    texts: (typeof TEXTS)[Language],
  ): Promise<BotPluginReply> {
    const [action, id, pagePart] = payload
      .slice(CALLBACK_PREFIX.length)
      .split(':');

    if (action === 'cancel') {
      return this.handleCancel(user, texts);
    }
    if (action === 'page') {
      // `taxi:page:<n>` has only two segments — the page rides in `id`,
      // unlike `taxi:svc:<serviceId>:<page>` where pagePart is the page.
      return this.handlePage(user, id, texts);
    }
    if (action === 'back') {
      return this.handleBack(user, texts);
    }

    const draft = await this.prisma.taxiOrder.findFirst({
      where: { userId: user.id, status: 'DRAFT' },
    });
    if (!draft) {
      return texts.inactive;
    }

    if (action === 'opt') {
      // A dynamic-step option press (design D3): the draft's current step
      // must match the option's step — checked inside selectOption.
      return this.selectOption(draft, id, user, texts);
    }

    // The step the press belongs to (design D2): a press for a step the
    // draft has not reached (or whose step is gone) is stale — same polite
    // reply, no state change.
    const requiredStep: Record<string, DraftStep> = {
      from: 'from',
      to: 'to',
      svc: 'svc',
      done: 'svc',
      confirm: 'confirm',
    };
    if (draft.draftStep !== requiredStep[action]) {
      return texts.inactive;
    }

    switch (action) {
      case 'from':
        return this.selectCity(draft, id, 'fromCityId', user, texts);
      case 'to':
        return this.selectCity(draft, id, 'toCityId', user, texts);
      case 'svc':
        return this.toggleService(draft, id, user, texts, parsePage(pagePart));
      case 'done':
        return this.finishServices(draft, user, texts);
      case 'confirm':
        return this.confirm(draft, user, texts);
      default:
        return texts.inactive;
    }
  }

  private async handleCancel(
    user: User,
    texts: (typeof TEXTS)[Language],
  ): Promise<BotPluginReply> {
    const draft = await this.prisma.taxiOrder.findFirst({
      where: { userId: user.id, status: 'DRAFT' },
    });
    if (!draft) {
      return texts.inactive;
    }
    await this.prisma.taxiOrder.delete({ where: { id: draft.id } });
    return texts.cancelled;
  }

  /**
   * Page navigation (`taxi:page:<n>`, design D4): re-renders the current
   * dictionary step at the requested page. Pages outside the actual range
   * clamp to the edge, so a catalog that shrank under an old message still
   * answers with a valid screen instead of the stale-button refusal; the
   * confirmation screen has no pagination, so presses there are stale by
   * definition.
   */
  private async handlePage(
    user: User,
    pagePart: string | undefined,
    texts: (typeof TEXTS)[Language],
  ): Promise<BotPluginReply> {
    const draft = await this.prisma.taxiOrder.findFirst({
      where: { userId: user.id, status: 'DRAFT' },
    });
    if (!draft || draft.draftStep === 'confirm') {
      return texts.inactive;
    }
    // Page navigation is an in-place edit of the screen message (design D12).
    return this.renderStep(
      await this.reanchor(draft),
      user,
      texts,
      parsePage(pagePart),
      true,
    );
  }

  /**
   * «Назад» to the previous step (design D13): page 1 of every step after
   * the first renders the button, and the press moves the cursor one entry
   * back in the active sequence. Rolling back to a dynamic step clears its
   * answer (spec «Назад» с динамического шага — the user re-picks it);
   * fixed steps keep their saved fields. Re-picking a parameter afterwards
   * resets the lower-priority ones. Presses without a draft, from the first
   * step or from the confirmation screen (which renders no «Назад») are
   * stale by definition. The re-render edits the screen message in place
   * (design D12).
   */
  private async handleBack(
    user: User,
    texts: (typeof TEXTS)[Language],
  ): Promise<BotPluginReply> {
    const draft = await this.prisma.taxiOrder.findFirst({
      where: { userId: user.id, status: 'DRAFT' },
    });
    if (!draft || draft.draftStep === 'from' || draft.draftStep === 'confirm') {
      return texts.inactive;
    }
    const sequence = await this.activeSequence();
    const index = sequence.indexOf(draft.draftStep as DraftStep);
    if (index <= 0) {
      return texts.inactive;
    }
    const previous = sequence[index - 1];
    const data: Record<string, unknown> = { draftStep: previous };
    const previousStepId = previous.startsWith('dyn:')
      ? previous.slice('dyn:'.length)
      : null;
    if (previousStepId) {
      // Clear the answer of the dynamic step we return to; the legacy
      // passenger/slot mirrors re-derive from the kept choices.
      const kept = draftChoices(draft).filter(
        (choice) => choice.stepId !== previousStepId,
      );
      Object.assign(data, await this.choiceWrites(kept));
    }
    const updated = await this.prisma.taxiOrder.update({
      where: { id: draft.id },
      data,
    });
    return this.renderStep(updated, user, texts, 1, true);
  }

  private async selectCity(
    draft: TaxiOrder,
    cityId: string | undefined,
    field: 'fromCityId' | 'toCityId',
    user: User,
    texts: (typeof TEXTS)[Language],
  ): Promise<BotPluginReply> {
    const city = cityId
      ? (await this.activeCities()).find((c) => c.id === cityId)
      : undefined;
    if (!city) {
      return texts.inactive;
    }
    const sequence = await this.activeSequence();
    const index = sequence.indexOf(field === 'fromCityId' ? 'from' : 'to');
    const updated = await this.prisma.taxiOrder.update({
      where: { id: draft.id },
      data: {
        [field]: city.id,
        // The destination sits below the departure in the sequence:
        // re-picking the departure resets it too (design D13).
        ...(field === 'fromCityId' ? { toCityId: null } : {}),
        draftStep: sequence[index + 1],
        // Re-picking a route point resets every lower-priority choice
        // (design D13 generalized): all dynamic answers are below the route,
        // and the legacy mirrors re-derive from the emptied set.
        ...(await this.choiceWrites([])),
        serviceIds: [],
      },
    });
    return this.renderStep(updated, user, texts, 1, true);
  }

  /**
   * Applies a dynamic-step answer (design D3): the option must belong to the
   * draft's current step (stale buttons of another step answer the polite
   * refusal). The answer upserts by step, everything below it resets
   * (`serviceIds` included — design D13), and the cursor advances to the
   * next entry of the active sequence.
   */
  private async selectOption(
    draft: TaxiOrder,
    optionId: string | undefined,
    user: User,
    texts: (typeof TEXTS)[Language],
  ): Promise<BotPluginReply> {
    const option = optionId
      ? await this.prisma.taxiDynamicOption.findUnique({
          where: { id: optionId },
          include: { step: true },
        })
      : null;
    if (!option || !option.isActive || !option.step.isActive) {
      return texts.inactive;
    }
    const stepKey = `dyn:${option.stepId}` satisfies DraftStep;
    if (draft.draftStep !== stepKey) {
      return texts.inactive;
    }
    const sequence = await this.activeSequence();
    const index = sequence.indexOf(stepKey);
    if (index < 0) {
      return texts.inactive;
    }
    const lowerKeys = new Set(
      sequence.slice(index + 1).filter((key) => key.startsWith('dyn:')),
    );
    const kept = draftChoices(draft).filter(
      (choice) => !lowerKeys.has(`dyn:${choice.stepId}`),
    );
    const choices: DynamicChoice[] = [
      ...kept.filter((choice) => choice.stepId !== option.stepId),
      {
        stepId: option.stepId,
        stepTitle: option.step.title,
        optionId: option.id,
        optionLabel: option.label,
      },
    ];
    const updated = await this.prisma.taxiOrder.update({
      where: { id: draft.id },
      data: {
        draftStep: sequence[index + 1],
        serviceIds: [],
        // Legacy mirrors: the PAX option's value is the passenger count the
        // assignment matches against, the SLOT option's label is the
        // departure time (design D2).
        ...(await this.choiceWrites(choices)),
      },
    });
    return this.renderStep(updated, user, texts, 1, true);
  }

  private async toggleService(
    draft: TaxiOrder,
    serviceId: string | undefined,
    user: User,
    texts: (typeof TEXTS)[Language],
    page: number,
  ): Promise<BotPluginReply> {
    const service = serviceId
      ? await this.prisma.taxiExtraService.findFirst({
          where: { id: serviceId, isActive: true },
        })
      : null;
    if (!service) {
      return texts.inactive;
    }
    const ids = draftServiceIds(draft);
    const next = ids.includes(service.id)
      ? ids.filter((id) => id !== service.id)
      : [...ids, service.id];
    const updated = await this.prisma.taxiOrder.update({
      where: { id: draft.id },
      data: { serviceIds: next },
    });
    // The toggle re-renders the same page the pressed button came from (the
    // page rides in the payload — design D4), so the marker is visible where
    // the user just was. An in-place edit (design D12): the screen message is
    // rewritten, not appended.
    return this.renderStep(updated, user, texts, page, true);
  }

  private async finishServices(
    draft: TaxiOrder,
    user: User,
    texts: (typeof TEXTS)[Language],
  ): Promise<BotPluginReply> {
    const sequence = await this.activeSequence();
    const updated = await this.prisma.taxiOrder.update({
      where: { id: draft.id },
      data: { draftStep: sequence[sequence.indexOf('svc') + 1] },
    });
    return this.renderStep(updated, user, texts, 1, true);
  }

  /* ------------------------------- confirm ---------------------------------- */

  private async confirm(
    draft: TaxiOrder,
    user: User,
    texts: (typeof TEXTS)[Language],
  ): Promise<BotPluginReply> {
    if (!draft.fromCityId || !draft.toCityId) {
      return texts.inactive;
    }
    const [from, to] = await Promise.all([
      this.prisma.taxiCity.findUnique({ where: { id: draft.fromCityId } }),
      this.prisma.taxiCity.findUnique({ where: { id: draft.toCityId } }),
    ]);
    if (!from || !to) {
      return texts.noPrice;
    }

    const selectedIds = draftServiceIds(draft);
    const services = await this.prisma.taxiExtraService.findMany({
      where: { id: { in: selectedIds }, isActive: true },
      orderBy: [{ sortOrder: 'asc' }],
    });
    // Plain objects (not DTO instances) so the value fits Prisma's
    // InputJsonValue without an index-signature fight.
    const serviceSnapshot = services.map((service) => ({
      id: service.id,
      name: service.name,
      surcharge: service.surcharge,
    }));

    const priceBase = await this.priceMatrix.pairPrice(from.id, to.id);
    if (priceBase === null) {
      // Spec: заказ не сохраняется, черновик остаётся.
      return texts.noPrice;
    }
    const priceTotal =
      priceBase + services.reduce((sum, service) => sum + service.surcharge, 0);
    const requiredFeatureIds = services
      .filter((service) => service.isCarFeature)
      .map((service) => service.id);

    // Live dynamic answers only: a deactivated PAX step (or a deactivated
    // option on it) drops the capacity constraint (spec «Отключение
    // системного шага»); a step flagged affectsCarMatching filters the
    // assignment (D5).
    const { choices, passengerCount, slotLabel, color } =
      await this.liveChoices(draft);

    // Assignment + confirmation in one transaction (design D11).
    const order = await this.prisma.$transaction(async (tx) => {
      const car = await this.assignment.findFreeCar(
        passengerCount,
        requiredFeatureIds,
        color,
        tx,
      );
      if (!car) {
        return null;
      }
      return tx.taxiOrder.update({
        where: { id: draft.id },
        data: {
          status: 'NEW',
          carId: car.id,
          fromCityName: from.name,
          toCityName: to.name,
          // Legacy display fields stay part of the order DTO contract (D2).
          departureSlotLabel: slotLabel,
          passengerCount,
          serviceSnapshot,
          // Snapshot of the dynamic answers: later step/option edits never
          // rewrite it (spec «Сохранение выбора динамических шагов»).
          dynamicChoices: choices.map((choice) => ({
            stepId: choice.stepId,
            stepTitle: choice.stepTitle,
            optionId: choice.optionId,
            optionLabel: choice.optionLabel,
          })),
          priceBase,
          priceTotal,
          carSnapshot: {
            driverName: car.driver.fullName,
            model: car.model,
            plate: car.plate,
            color: car.color,
          },
          confirmedAt: new Date(),
        },
      });
    });

    if (!order) {
      // No free car: refusal, draft stays at the confirmation step.
      return texts.noCar;
    }
    return fill(texts.success, {
      id: order.id.slice(-6).toUpperCase(),
      total: String(priceTotal),
      car: (order.carSnapshot as { model: string }).model,
      plate: (order.carSnapshot as { plate: string }).plate,
      colorSuffix: '',
      driver: (order.carSnapshot as { driverName: string }).driverName,
    });
  }

  /* ---------------------------- step engine ------------------------------ */

  private async activeCities(): Promise<TaxiCity[]> {
    return this.prisma.taxiCity.findMany({
      where: { isActive: true },
      orderBy: [{ distanceKm: 'asc' }],
    });
  }

  /**
   * Active sequence of the wizard (design D4): from → to → active dynamic
   * steps that hold at least one active option (ordered by `sortOrder`, then
   * title — a step without options is as unpassable as a disabled one) →
   * extra services → confirmation. The «Шаг N/M» numbering derives from this
   * list, so admin edits to the dynamic steps apply mid-flight.
   */
  private async activeSequence(): Promise<DraftStep[]> {
    const steps = await this.prisma.taxiDynamicStep.findMany({
      where: { isActive: true, options: { some: { isActive: true } } },
      orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }],
    });
    return [
      'from',
      'to',
      ...steps.map((step) => `dyn:${step.id}` as DraftStep),
      'svc',
      'confirm',
    ];
  }

  /**
   * Re-anchoring (design D4): when the draft's cursor is no longer part of
   * the active sequence (its step was deleted or deactivated mid-flight),
   * the resume leads to the first dynamic step without a choice — or to the
   * services screen when every remaining one is answered. A valid cursor
   * passes through untouched.
   */
  private async reanchor(draft: TaxiOrder): Promise<TaxiOrder> {
    const sequence = await this.activeSequence();
    // The draft row stores the cursor verbatim; only a key of the active
    // sequence is a valid cursor (string column — narrowed here).
    if (sequence.includes(draft.draftStep as DraftStep)) {
      return draft;
    }
    const answered = new Set(
      draftChoices(draft).map((choice) => choice.stepId),
    );
    const next =
      sequence.find(
        (key) =>
          key.startsWith('dyn:') && !answered.has(key.slice('dyn:'.length)),
      ) ?? 'svc';
    return this.prisma.taxiOrder.update({
      where: { id: draft.id },
      data: { draftStep: next },
    });
  }

  /**
   * Draft writes that keep the dynamic-choices array and its legacy mirrors
   * consistent (design D2): `passengerCount` re-derives from the chosen PAX
   * option and `departureSlotLabel` from the chosen SLOT option, so a reset
   * or re-pick never leaves a stale number or time behind.
   */
  private async choiceWrites(
    choices: DynamicChoice[],
  ): Promise<Record<string, unknown>> {
    const optionIds = choices.map((choice) => choice.optionId);
    const options = optionIds.length
      ? await this.prisma.taxiDynamicOption.findMany({
          where: { id: { in: optionIds } },
          include: { step: true },
        })
      : [];
    const pax = options.find((option) => option.step.systemKey === 'PAX');
    const slot = options.find((option) => option.step.systemKey === 'SLOT');
    return {
      dynamicChoices: choices,
      passengerCount: pax?.value ?? null,
      departureSlotLabel: slot?.label ?? null,
    };
  }

  /**
   * The draft's dynamic answers that are still live: both the answered step
   * and the chosen option must exist and be active, so the answer of a
   * deactivated step or option stops constraining the order and the summary
   * (spec «Отключение системного шага количества человек»). Returned in the
   * active-sequence order, with the option rows resolved for the system
   * keys.
   */
  private async liveChoices(draft: TaxiOrder): Promise<{
    choices: Array<DynamicChoice & { option: TaxiDynamicOption }>;
    passengerCount: number | null;
    slotLabel: string | null;
    color: string | null;
  }> {
    const sequence = await this.activeSequence();
    const chosen = draftChoices(draft).filter((choice) =>
      sequence.includes(`dyn:${choice.stepId}`),
    );
    const optionIds = chosen.map((choice) => choice.optionId);
    const options = optionIds.length
      ? await this.prisma.taxiDynamicOption.findMany({
          where: { id: { in: optionIds }, isActive: true },
          include: { step: true },
        })
      : [];
    const byId = new Map(options.map((option) => [option.id, option]));
    const live = chosen.flatMap((choice) => {
      const option = byId.get(choice.optionId);
      return option ? [{ ...choice, option }] : [];
    });
    live.sort(
      (a, b) =>
        sequence.indexOf(`dyn:${a.stepId}`) -
        sequence.indexOf(`dyn:${b.stepId}`),
    );
    const pax = live.find((choice) => choice.option.step.systemKey === 'PAX');
    const slot = live.find((choice) => choice.option.step.systemKey === 'SLOT');
    const colorChoice = live.find(
      (choice) => choice.option.step.affectsCarMatching,
    );
    return {
      choices: live,
      passengerCount: pax?.option.value ?? null,
      slotLabel: slot?.option.label ?? null,
      color: colorChoice ? colorChoice.option.label : null,
    };
  }

  /**
   * Renders the screen for the draft's current step. `editLast` (design D12)
   * marks the rendered step screen as an in-place edit of the wizard's
   * message; refusal strings (empty dictionaries) stay new messages — they
   * are terminal replies, not step screens. Callers re-anchor the draft
   * first; a defensive refusal keeps an impossible cursor from rendering an
   * empty screen.
   */
  private async renderStep(
    draft: TaxiOrder,
    user: User,
    texts: (typeof TEXTS)[Language],
    page = 1,
    editLast = false,
  ): Promise<BotPluginReply> {
    const sequence = await this.activeSequence();
    const index = sequence.indexOf(draft.draftStep as DraftStep);
    if (index < 0) {
      return texts.inactive;
    }
    // «Назад» renders on page 1 of every step after the first (design D13).
    const stepBack = index > 0;
    const numbers = { n: String(index + 1), m: String(sequence.length) };
    switch (draft.draftStep) {
      case 'from': {
        const cities = await this.activeCities();
        return this.pagedReply(
          cities.map((city): KeyboardButtonDto => ({
            title: city.name,
            callbackData: `taxi:from:${city.id}`,
          })),
          page,
          fill(texts.from, numbers),
          texts,
          undefined,
          stepBack,
          editLast,
        );
      }
      case 'to': {
        const cities = (await this.activeCities()).filter(
          (city) => city.id !== draft.fromCityId,
        );
        if (cities.length === 0) {
          return texts.toUnavailable;
        }
        return this.pagedReply(
          cities.map((city): KeyboardButtonDto => ({
            title: city.name,
            callbackData: `taxi:to:${city.id}`,
          })),
          page,
          fill(texts.to, numbers),
          texts,
          undefined,
          stepBack,
          editLast,
        );
      }
      case 'svc': {
        const services = await this.prisma.taxiExtraService.findMany({
          where: { isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        });
        const selected = draftServiceIds(draft);
        return this.pagedReply(
          services.map((service): KeyboardButtonDto => ({
            title: `${selected.includes(service.id) ? SELECTED_MARKER : ''}${service.name} (+${service.surcharge} ₽)`,
            callbackData: `taxi:svc:${service.id}:${page}`,
          })),
          page,
          fill(texts.svc, numbers),
          texts,
          { title: texts.svcDone, callbackData: 'taxi:done' },
          stepBack,
          editLast,
        );
      }
      case 'confirm':
        return this.renderConfirmation(draft, texts, editLast);
      default: {
        // A dynamic step (design D4): the reply is the step's title verbatim
        // (admin content, no localization), the buttons are its active
        // options; the choice carries `taxi:opt:<optionId>` (design D3).
        const stepId = draft.draftStep.slice('dyn:'.length);
        const step = await this.prisma.taxiDynamicStep.findUnique({
          where: { id: stepId },
          include: {
            options: {
              where: { isActive: true },
              orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
            },
          },
        });
        if (!step || step.options.length === 0) {
          return texts.inactive;
        }
        return this.pagedReply(
          step.options.map((option): KeyboardButtonDto => ({
            title: option.label,
            callbackData: `taxi:opt:${option.id}`,
          })),
          page,
          `${fill(texts.stepPrefix, numbers)}${step.title}`,
          texts,
          undefined,
          stepBack,
          editLast,
        );
      }
    }
  }

  /**
   * Renders one page of a dictionary step (design D4): at most PAGE_SIZE
   * item buttons plus navigation and control buttons, staying within
   * MAX_BUTTONS on every page — 7 items + back + next + done + cancel + the
   * automatic main-menu button = 12. The page lives in the button payloads
   * only; the draft row is untouched, and the title gains a «page N of M»
   * suffix only when paginated. With `stepBack` (design D13) page 1 renders
   * «Назад» as a step rollback (`taxi:back`) — later pages keep the page-nav
   * «Назад»; step 1 passes false and never shows the button. With `editLast`
   * (design D12) the screen reply is an in-place edit of the wizard's
   * message. Every step screen carries `navigation: true` (design D3) so the
   * dispatcher appends the automatic main-menu button before validation.
   */
  private pagedReply(
    items: KeyboardButtonDto[],
    page: number,
    title: string,
    texts: (typeof TEXTS)[Language],
    done?: KeyboardButtonDto,
    stepBack = false,
    editLast = false,
  ): BotPluginReply {
    const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
    const current = Math.min(Math.max(1, page), pages);
    const buttons: KeyboardButtonDto[] = items.slice(
      (current - 1) * PAGE_SIZE,
      current * PAGE_SIZE,
    );
    if (current > 1) {
      buttons.push({
        title: texts.backBtn,
        callbackData: `taxi:page:${current - 1}`,
      });
    } else if (stepBack) {
      // Page 1 of a step after the first: «Назад» rolls back (design D13).
      buttons.push({ title: texts.backBtn, callbackData: 'taxi:back' });
    }
    if (current < pages) {
      buttons.push({
        title: texts.nextBtn,
        callbackData: `taxi:page:${current + 1}`,
      });
    }
    if (done) {
      buttons.push(done);
    }
    buttons.push({ title: texts.cancelBtn, callbackData: 'taxi:cancel' });
    return {
      text:
        pages > 1
          ? `${title} (${fill(texts.pageOf, {
              page: String(current),
              pages: String(pages),
            })})`
          : title,
      buttons,
      navigation: true,
      ...(editLast ? { editLast: true } : {}),
    };
  }

  private async renderConfirmation(
    draft: TaxiOrder,
    texts: (typeof TEXTS)[Language],
    editLast: boolean,
  ): Promise<BotPluginReply> {
    const sequence = await this.activeSequence();
    const numbers = {
      n: String(sequence.indexOf('confirm') + 1),
      m: String(sequence.length),
    };
    const [from, to] = await Promise.all([
      draft.fromCityId
        ? this.prisma.taxiCity.findUnique({ where: { id: draft.fromCityId } })
        : null,
      draft.toCityId
        ? this.prisma.taxiCity.findUnique({ where: { id: draft.toCityId } })
        : null,
    ]);
    const { choices } = await this.liveChoices(draft);
    const selectedIds = draftServiceIds(draft);
    const services = await this.prisma.taxiExtraService.findMany({
      where: { id: { in: selectedIds }, isActive: true },
      orderBy: [{ sortOrder: 'asc' }],
    });

    const priceBase =
      from && to ? await this.priceMatrix.pairPrice(from.id, to.id) : null;
    if (priceBase === null) {
      // No price for the pair: refuse but keep the draft (spec).
      return texts.noPrice;
    }
    const surcharges = services.reduce(
      (sum, service) => sum + service.surcharge,
      0,
    );
    // One «заголовок шага: подпись варианта» line per live dynamic answer
    // (spec «Сводка с динамическим выбором»); the system steps read like the
    // former «Время выезда» / «Пассажиров» rows.
    const dynamicLines = choices.map(
      (choice) => `${choice.stepTitle}: ${choice.optionLabel}`,
    );
    return {
      text: `${fill(texts.confirm, numbers)}\n\n${fill(texts.confirmDetails, {
        from: from?.name ?? '—',
        to: to?.name ?? '—',
        dynamic: dynamicLines.join('\n') || texts.confirmServicesNone,
        services:
          services.map((service) => service.name).join(', ') ||
          texts.confirmServicesNone,
        base: String(priceBase),
        total: String(priceBase + surcharges),
      })}`,
      buttons: [
        { title: texts.confirmBtn, callbackData: 'taxi:confirm' },
        { title: texts.cancelBtn, callbackData: 'taxi:cancel' },
      ],
      navigation: true,
      ...(editLast ? { editLast: true } : {}),
    };
  }
}
