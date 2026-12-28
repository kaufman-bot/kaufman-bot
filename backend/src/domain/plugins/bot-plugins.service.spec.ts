import { Logger } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../../generated/prisma/client.js';
import {
  BotPluginTaskStatus,
  MessageSenderRole,
} from '../../generated/prisma/enums.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ChatEventsService } from '../services/chat-events.service.js';
import type { MessageChannelService } from '../services/message-channel.service.js';
import { BotPlugin, BotPluginReply } from './bot-plugin.interface.js';
import { BotPluginsService } from './bot-plugins.service.js';

const makePrismaMock = () => {
  const messageCreate = vi.fn();
  const messageFindFirst = vi.fn();
  const messageUpdate = vi.fn();
  const taskUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
  const taskFindMany = vi.fn().mockResolvedValue([]);
  const conversationFindUnique = vi.fn();
  const userFindUnique = vi.fn();
  const $transaction = vi.fn(async (fn: (tx: unknown) => unknown) =>
    fn({
      message: {
        create: messageCreate,
        findFirst: messageFindFirst,
        update: messageUpdate,
      },
      botPluginTask: { updateMany: taskUpdateMany },
    }),
  );

  return {
    messageCreate,
    messageFindFirst,
    messageUpdate,
    taskUpdateMany,
    taskFindMany,
    conversationFindUnique,
    userFindUnique,
    $transaction,
    instance: {
      message: {
        create: messageCreate,
        findFirst: messageFindFirst,
        update: messageUpdate,
      },
      botPluginTask: { updateMany: taskUpdateMany, findMany: taskFindMany },
      conversation: { findUnique: conversationFindUnique },
      user: { findUnique: userFindUnique },
      $transaction,
    } as unknown as PrismaService,
  };
};

const makeChatEventsMock = () => {
  const publish = vi.fn();
  return {
    publish,
    instance: { publish } as unknown as ChatEventsService,
  };
};

const makeMessageChannelMock = () => {
  const resolveDelivery = vi
    .fn()
    .mockResolvedValue({ channel: 'WEB', botName: null });
  return {
    resolveDelivery,
    instance: { resolveDelivery } as unknown as MessageChannelService,
  };
};

const makePlugin = (
  name: string,
  canHandle: boolean,
  reply: BotPluginReply,
) => ({
  name,
  canHandle: vi.fn().mockReturnValue(canHandle),
  handle: vi.fn().mockReturnValue(reply),
});

const user = { id: 'user-1', timezone: null } as unknown as User;

const pendingTask = {
  id: 'task-1',
  messageId: 'msg-in',
  status: BotPluginTaskStatus.PENDING,
  createdAt: new Date('2024-01-01T00:00:00Z'),
  updatedAt: new Date('2024-01-01T00:00:00Z'),
  message: {
    id: 'msg-in',
    conversationId: 'conv-1',
    senderRole: MessageSenderRole.USER,
    content: 'ping',
    channel: 'WEB',
    readAt: null,
    createdAt: new Date('2024-01-01T00:00:00Z'),
  },
};

describe('BotPluginsService', () => {
  let prismaMock: ReturnType<typeof makePrismaMock>;
  let chatEventsMock: ReturnType<typeof makeChatEventsMock>;
  let messageChannelMock: ReturnType<typeof makeMessageChannelMock>;

  const createService = (...plugins: BotPlugin[]) =>
    new BotPluginsService(
      plugins,
      prismaMock.instance,
      chatEventsMock.instance,
      messageChannelMock.instance,
    );

  beforeEach(() => {
    prismaMock = makePrismaMock();
    chatEventsMock = makeChatEventsMock();
    messageChannelMock = makeMessageChannelMock();
    prismaMock.messageCreate.mockResolvedValue({
      id: 'msg-bot',
      content: 'reply',
      createdAt: new Date('2024-01-01T00:00:00Z'),
    });
  });

  describe('dispatchAndReply', () => {
    it('handles the message with the first matching plugin only', async () => {
      const first = makePlugin('first', true, 'first reply');
      const second = makePlugin('second', true, 'second reply');
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-bot',
        content: 'first reply',
        createdAt: new Date('2024-01-01T00:00:00Z'),
      });

      const service = createService(first as BotPlugin, second as BotPlugin);
      await service.dispatchAndReply('conv-1', user, 'ping', 'msg-in');

      // The outbox task is claimed before any plugin runs
      expect(prismaMock.taskUpdateMany).toHaveBeenCalledWith({
        where: { messageId: 'msg-in', status: BotPluginTaskStatus.PENDING },
        data: { status: BotPluginTaskStatus.PROCESSING },
      });
      expect(first.handle).toHaveBeenCalledWith({
        user,
        content: 'ping',
        kind: 'TEXT',
      });
      expect(second.handle).not.toHaveBeenCalled();
      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: {
          conversationId: 'conv-1',
          senderRole: MessageSenderRole.BOT,
          content: 'first reply',
          channel: 'WEB',
          botName: null,
          operatorEmail: null,
        },
      });
      expect(chatEventsMock.publish).toHaveBeenCalledWith({
        conversationId: 'conv-1',
        messageId: 'msg-bot',
        senderRole: MessageSenderRole.BOT,
        content: 'first reply',
        createdAt: '2024-01-01T00:00:00.000Z',
      });
    });

    it('resolves the delivery from the trigger channel snapshot (telegram trigger)', async () => {
      messageChannelMock.resolveDelivery.mockResolvedValue({
        channel: 'TELEGRAM',
        botName: 'Kaufman Bot',
      });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-bot',
        content: 'pong',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        channel: 'TELEGRAM',
        botName: 'Kaufman Bot',
        operatorEmail: null,
      });

      const service = createService(
        makePlugin('echo', true, 'pong') as BotPlugin,
      );
      await service.dispatchAndReply(
        'conv-1',
        user,
        'ping',
        'msg-in',
        'TEXT',
        'TELEGRAM',
      );

      expect(messageChannelMock.resolveDelivery).toHaveBeenCalledWith(
        'TELEGRAM',
        user,
      );
      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          channel: 'TELEGRAM',
          botName: 'Kaufman Bot',
          operatorEmail: null,
        }),
      });
      expect(chatEventsMock.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'TELEGRAM',
          botName: 'Kaufman Bot',
          operatorEmail: null,
        }),
      );
    });

    it('passes a web trigger through even when the user is bound (context over binding)', async () => {
      const service = createService(
        makePlugin('echo', true, 'pong') as BotPlugin,
      );
      await service.dispatchAndReply(
        'conv-1',
        user,
        'ping',
        'msg-in',
        'TEXT',
        'WEB',
      );

      // The context channel wins over the binding — the gate itself (WEB
      // context stays web-only) is covered by MessageChannelService specs.
      expect(messageChannelMock.resolveDelivery).toHaveBeenCalledWith(
        'WEB',
        user,
      );
    });

    it('commits the reply and the DONE status in one transaction', async () => {
      const service = createService(
        makePlugin('echo', true, 'pong') as BotPlugin,
      );
      await service.dispatchAndReply('conv-1', user, 'ping', 'msg-in');

      expect(prismaMock.taskUpdateMany).toHaveBeenCalledWith({
        where: { messageId: 'msg-in', status: BotPluginTaskStatus.PROCESSING },
        data: { status: BotPluginTaskStatus.DONE },
      });
    });

    it('skips dispatch when the task is not PENDING (already claimed or done)', async () => {
      prismaMock.taskUpdateMany.mockResolvedValue({ count: 0 });
      const plugin = makePlugin('first', true, 'first reply');

      const service = createService(plugin as BotPlugin);
      await service.dispatchAndReply('conv-1', user, 'ping', 'msg-in');

      expect(plugin.handle).not.toHaveBeenCalled();
      expect(prismaMock.messageCreate).not.toHaveBeenCalled();
      expect(chatEventsMock.publish).not.toHaveBeenCalled();
      // Only the claim attempt happened, no completion update
      expect(prismaMock.taskUpdateMany).toHaveBeenCalledTimes(1);
    });

    it('completes the task without a reply when no plugin matches', async () => {
      const service = createService(
        makePlugin('first', false, 'first reply') as BotPlugin,
      );

      await service.dispatchAndReply('conv-1', user, 'anything', 'msg-in');

      expect(prismaMock.messageCreate).not.toHaveBeenCalled();
      expect(chatEventsMock.publish).not.toHaveBeenCalled();
      expect(prismaMock.taskUpdateMany).toHaveBeenCalledWith({
        where: { messageId: 'msg-in', status: BotPluginTaskStatus.PROCESSING },
        data: { status: BotPluginTaskStatus.DONE },
      });
    });

    it('closes the task without a reply when the plugin fails', async () => {
      const failing = makePlugin('failing', true, 'unused');
      failing.handle = vi.fn().mockRejectedValue(new Error('boom'));

      const service = createService(failing as BotPlugin);

      await expect(
        service.dispatchAndReply('conv-1', user, 'ping', 'msg-in'),
      ).resolves.toBeUndefined();
      expect(prismaMock.messageCreate).not.toHaveBeenCalled();
      expect(chatEventsMock.publish).not.toHaveBeenCalled();
      expect(prismaMock.taskUpdateMany).toHaveBeenCalledWith({
        where: { messageId: 'msg-in', status: BotPluginTaskStatus.PROCESSING },
        data: { status: BotPluginTaskStatus.DONE },
      });
    });

    it('rewrites the latest bot message when the reply requests editLast', async () => {
      const stepButtons = [{ title: 'Next', callbackData: 'taxi:page:2' }];
      prismaMock.messageFindFirst.mockResolvedValue({
        id: 'msg-prev',
        conversationId: 'conv-1',
        senderRole: MessageSenderRole.BOT,
        content: 'Step 1',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        channel: 'WEB',
        botName: null,
        operatorEmail: null,
      });
      prismaMock.messageUpdate.mockResolvedValue({
        id: 'msg-prev',
        conversationId: 'conv-1',
        senderRole: MessageSenderRole.BOT,
        content: 'Step 2',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        channel: 'WEB',
        botName: null,
        operatorEmail: null,
      });
      const plugin = {
        ...makePlugin('taxi', true, {
          text: 'Step 2',
          buttons: stepButtons,
          editLast: true,
        }),
        handlesCallbacks: true,
      };

      const service = createService(plugin as BotPlugin);
      await service.dispatchAndReply(
        'conv-1',
        user,
        'taxi:from:1',
        'msg-in',
        'BUTTON',
      );

      expect(prismaMock.messageFindFirst).toHaveBeenCalledWith({
        where: { conversationId: 'conv-1', senderRole: MessageSenderRole.BOT },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      expect(prismaMock.messageUpdate).toHaveBeenCalledWith({
        where: { id: 'msg-prev' },
        data: {
          content: 'Step 2',
          buttons: [
            ...stepButtons,
            { title: 'Back to main menu', callbackData: 'menu:home' },
          ],
        },
      });
      expect(prismaMock.messageCreate).not.toHaveBeenCalled();
      expect(chatEventsMock.publish).toHaveBeenCalledWith(
        expect.objectContaining({ messageId: 'msg-prev', edited: true }),
      );
    });

    it('falls back to a new message when there is no bot message to edit', async () => {
      prismaMock.messageFindFirst.mockResolvedValue(null);
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-bot',
        content: 'Step 2',
        createdAt: new Date('2024-01-01T00:00:00Z'),
      });
      const plugin = makePlugin('taxi', true, {
        text: 'Step 2',
        editLast: true,
      });

      const service = createService(plugin as BotPlugin);
      await service.dispatchAndReply('conv-1', user, '/taxi', 'msg-in');

      expect(prismaMock.messageCreate).toHaveBeenCalledTimes(1);
      const event = chatEventsMock.publish.mock.calls[0][0] as {
        edited?: boolean;
      };
      expect(event.edited).toBeUndefined();
    });

    it('gives an edited reply without plugin buttons the automatic menu button', async () => {
      prismaMock.messageFindFirst.mockResolvedValue({
        id: 'msg-prev',
        createdAt: new Date('2024-01-01T00:00:00Z'),
      });
      prismaMock.messageUpdate.mockResolvedValue({
        id: 'msg-prev',
        conversationId: 'conv-1',
        senderRole: MessageSenderRole.BOT,
        content: 'cancelled',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        channel: 'WEB',
        botName: null,
        operatorEmail: null,
      });
      const plugin = makePlugin('taxi', true, {
        text: 'cancelled',
        editLast: true,
      });

      const service = createService(plugin as BotPlugin);
      await service.dispatchAndReply('conv-1', user, '/taxi', 'msg-in');

      expect(prismaMock.messageUpdate).toHaveBeenCalledWith({
        where: { id: 'msg-prev' },
        // Any editLast reply is a navigation screen: the automatic back button
        // becomes its only button.
        data: {
          content: 'cancelled',
          buttons: [{ title: 'Back to main menu', callbackData: 'menu:home' }],
        },
      });
    });
  });

  describe('main menu', () => {
    const ruUser = {
      id: 'user-1',
      timezone: null,
      language: 'ru',
    } as unknown as User;
    const enUser = {
      id: 'user-1',
      timezone: null,
      language: 'en',
    } as unknown as User;

    const makeMenuPlugin = (
      name: string,
      title: { en: string; ru: string },
      openReply:
        | BotPluginReply
        | (() => BotPluginReply | Promise<BotPluginReply>),
    ) => {
      const open = vi.fn(
        typeof openReply === 'function' ? openReply : () => openReply,
      );
      return {
        name,
        menu: { title, open },
        canHandle: vi.fn().mockReturnValue(false),
        handle: vi.fn(),
      };
    };

    it('answers /start with a new localized menu of declared plugins in registration order', async () => {
      const ping = makeMenuPlugin(
        'ping-pong',
        { en: 'Ping-Pong', ru: 'Пинг-понг' },
        'pong',
      );
      const hidden = makePlugin('hidden', true, 'never');
      const time = makeMenuPlugin(
        'time',
        { en: 'Time', ru: 'Время' },
        'now',
      );
      const service = createService(
        ping as unknown as BotPlugin,
        hidden as BotPlugin,
        time as unknown as BotPlugin,
      );

      await service.dispatchAndReply('conv-1', ruUser, '/start', 'msg-in');

      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: {
          conversationId: 'conv-1',
          senderRole: MessageSenderRole.BOT,
          content: expect.stringContaining('KaufmanBot'),
          buttons: [
            { title: 'Пинг-понг', callbackData: 'menu:open:ping-pong' },
            { title: 'Время', callbackData: 'menu:open:time' },
          ],
          channel: 'WEB',
          botName: null,
          operatorEmail: null,
        },
      });
      expect(prismaMock.messageFindFirst).not.toHaveBeenCalled();
      expect(hidden.canHandle).not.toHaveBeenCalled();
      expect(hidden.handle).not.toHaveBeenCalled();
    });

    it('recognizes /start case-insensitively with surrounding spaces', async () => {
      const ping = makeMenuPlugin(
        'ping-pong',
        { en: 'Ping-Pong', ru: 'Пинг-понг' },
        'pong',
      );
      const service = createService(ping as unknown as BotPlugin);

      await service.dispatchAndReply('conv-1', enUser, '  /START  ', 'msg-in');

      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          content: expect.stringContaining('KaufmanBot'),
          buttons: [
            { title: 'Ping-Pong', callbackData: 'menu:open:ping-pong' },
          ],
        }),
      });
    });

    it('intercepts /start before plugin matching', async () => {
      const grabby = makePlugin('grabby', true, 'not the menu');
      const service = createService(grabby as BotPlugin);

      await service.dispatchAndReply('conv-1', enUser, '/start', 'msg-in');

      expect(grabby.canHandle).not.toHaveBeenCalled();
      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          content: expect.stringContaining('KaufmanBot'),
        }),
      });
    });

    it('replaces the current plugin screen with the main menu on menu:home', async () => {
      const ping = makeMenuPlugin(
        'ping-pong',
        { en: 'Ping-Pong', ru: 'Пинг-понг' },
        'pong',
      );
      prismaMock.messageFindFirst.mockResolvedValue({ id: 'msg-prev' });
      prismaMock.messageUpdate.mockResolvedValue({
        id: 'msg-prev',
        conversationId: 'conv-1',
        senderRole: MessageSenderRole.BOT,
        content: 'menu',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        channel: 'WEB',
        botName: null,
        operatorEmail: null,
      });
      const service = createService(ping as unknown as BotPlugin);

      await service.dispatchAndReply(
        'conv-1',
        ruUser,
        'menu:home',
        'msg-in',
        'BUTTON',
      );

      expect(prismaMock.messageCreate).not.toHaveBeenCalled();
      expect(prismaMock.messageUpdate).toHaveBeenCalledWith({
        where: { id: 'msg-prev' },
        data: {
          content: expect.stringContaining('KaufmanBot'),
          buttons: [
            { title: 'Пинг-понг', callbackData: 'menu:open:ping-pong' },
          ],
        },
      });
      expect(chatEventsMock.publish).toHaveBeenCalledWith(
        expect.objectContaining({ messageId: 'msg-prev', edited: true }),
      );
    });

    it('opens a single-reply plugin from the menu with editLast and the back button', async () => {
      const ping = makeMenuPlugin(
        'ping-pong',
        { en: 'Ping-Pong', ru: 'Пинг-понг' },
        'pong',
      );
      prismaMock.messageFindFirst.mockResolvedValue({ id: 'msg-prev' });
      prismaMock.messageUpdate.mockResolvedValue({
        id: 'msg-prev',
        conversationId: 'conv-1',
        senderRole: MessageSenderRole.BOT,
        content: 'pong',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        channel: 'WEB',
        botName: null,
        operatorEmail: null,
      });
      const service = createService(ping as unknown as BotPlugin);

      await service.dispatchAndReply(
        'conv-1',
        ruUser,
        'menu:open:ping-pong',
        'msg-in',
        'BUTTON',
      );

      expect(ping.menu.open).toHaveBeenCalledWith({ user: ruUser });
      expect(prismaMock.messageCreate).not.toHaveBeenCalled();
      expect(prismaMock.messageUpdate).toHaveBeenCalledWith({
        where: { id: 'msg-prev' },
        data: {
          content: 'pong',
          buttons: [
            { title: 'Перейти в главное меню', callbackData: 'menu:home' },
          ],
        },
      });
      expect(chatEventsMock.publish).toHaveBeenCalledWith(
        expect.objectContaining({ messageId: 'msg-prev', edited: true }),
      );
    });

    it('opens a plugin screen with its buttons and appends the menu button last', async () => {
      const settingsButtons = [
        { title: 'English', callbackData: 'settings:language:en' },
        { title: 'Русский', callbackData: 'settings:language:ru' },
      ];
      const settings = makeMenuPlugin(
        'settings',
        { en: 'Settings', ru: 'Настройки' },
        { text: 'Настройки', buttons: settingsButtons },
      );
      prismaMock.messageFindFirst.mockResolvedValue({ id: 'msg-prev' });
      prismaMock.messageUpdate.mockResolvedValue({
        id: 'msg-prev',
        conversationId: 'conv-1',
        senderRole: MessageSenderRole.BOT,
        content: 'Настройки',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        channel: 'WEB',
        botName: null,
        operatorEmail: null,
      });
      const service = createService(settings as unknown as BotPlugin);

      await service.dispatchAndReply(
        'conv-1',
        ruUser,
        'menu:open:settings',
        'msg-in',
        'BUTTON',
      );

      expect(settings.menu.open).toHaveBeenCalledWith({ user: ruUser });
      expect(prismaMock.messageUpdate).toHaveBeenCalledWith({
        where: { id: 'msg-prev' },
        data: {
          content: 'Настройки',
          buttons: [
            ...settingsButtons,
            { title: 'Перейти в главное меню', callbackData: 'menu:home' },
          ],
        },
      });
    });

    it('shows the main menu in place when the pressed plugin is unknown', async () => {
      const ping = makeMenuPlugin(
        'ping-pong',
        { en: 'Ping-Pong', ru: 'Пинг-понг' },
        'pong',
      );
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => {});
      prismaMock.messageFindFirst.mockResolvedValue({ id: 'msg-prev' });
      prismaMock.messageUpdate.mockResolvedValue({
        id: 'msg-prev',
        conversationId: 'conv-1',
        senderRole: MessageSenderRole.BOT,
        content: 'menu',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        channel: 'WEB',
        botName: null,
        operatorEmail: null,
      });
      const service = createService(ping as unknown as BotPlugin);

      await service.dispatchAndReply(
        'conv-1',
        enUser,
        'menu:open:ghost',
        'msg-in',
        'BUTTON',
      );

      expect(prismaMock.messageCreate).not.toHaveBeenCalled();
      expect(prismaMock.messageUpdate).toHaveBeenCalledWith({
        where: { id: 'msg-prev' },
        data: {
          content: expect.stringContaining('KaufmanBot'),
          buttons: [
            { title: 'Ping-Pong', callbackData: 'menu:open:ping-pong' },
          ],
        },
      });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('ghost'));
      warn.mockRestore();
    });

    it('closes the task without a reply when opening a plugin from the menu fails', async () => {
      const broken = makeMenuPlugin(
        'broken',
        { en: 'Broken', ru: 'Сломан' },
        () => {
          throw new Error('boom');
        },
      );
      const loggerError = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => {});
      const service = createService(broken as unknown as BotPlugin);

      await service.dispatchAndReply(
        'conv-1',
        enUser,
        'menu:open:broken',
        'msg-in',
        'BUTTON',
      );

      expect(prismaMock.messageCreate).not.toHaveBeenCalled();
      expect(prismaMock.messageUpdate).not.toHaveBeenCalled();
      expect(loggerError).toHaveBeenCalledWith(
        expect.stringContaining('failed to open'),
      );
      loggerError.mockRestore();
    });

    it('adds the back button to a navigation reply and keeps it a new message', async () => {
      const settingsButtons = [
        { title: 'English', callbackData: 'settings:language:en' },
        { title: 'Русский', callbackData: 'settings:language:ru' },
      ];
      const plugin = makePlugin('settings', true, {
        text: 'Настройки',
        buttons: settingsButtons,
        navigation: true,
      });
      const service = createService(plugin as BotPlugin);

      await service.dispatchAndReply('conv-1', ruUser, '/settings', 'msg-in');

      expect(prismaMock.messageFindFirst).not.toHaveBeenCalled();
      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: {
          conversationId: 'conv-1',
          senderRole: MessageSenderRole.BOT,
          content: 'Настройки',
          buttons: [
            ...settingsButtons,
            { title: 'Перейти в главное меню', callbackData: 'menu:home' },
          ],
          channel: 'WEB',
          botName: null,
          operatorEmail: null,
        },
      });
    });

    it('does not add the back button to terminal string replies', async () => {
      const taxi = makePlugin('taxi', true, 'Order #1 submitted!');
      const service = createService(taxi as BotPlugin);

      await service.dispatchAndReply('conv-1', ruUser, 'receipt', 'msg-in');

      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: {
          conversationId: 'conv-1',
          senderRole: MessageSenderRole.BOT,
          content: 'Order #1 submitted!',
          channel: 'WEB',
          botName: null,
          operatorEmail: null,
        },
      });
    });

    it('accepts 11 plugin buttons plus the back button and rejects 12 plus the back button', async () => {
      const buttons = (count: number) =>
        Array.from({ length: count }, (_, index) => ({
          title: `Option ${index + 1}`,
          callbackData: `opt:${index + 1}`,
        }));
      const okPlugin = makePlugin('ok', true, {
        text: 'Page',
        buttons: buttons(11),
        navigation: true,
      });
      const okService = createService(okPlugin as BotPlugin);

      await okService.dispatchAndReply('conv-1', enUser, '/step', 'msg-in');

      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          buttons: [
            ...buttons(11),
            { title: 'Back to main menu', callbackData: 'menu:home' },
          ],
        }),
      });

      prismaMock.messageCreate.mockClear();
      const loggerError = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => {});
      const tooManyPlugin = makePlugin('too-many', true, {
        text: 'Page',
        buttons: buttons(12),
        navigation: true,
      });
      const badService = createService(tooManyPlugin as BotPlugin);

      await badService.dispatchAndReply('conv-1', enUser, '/step', 'msg-in');

      expect(prismaMock.messageCreate).not.toHaveBeenCalled();
      expect(loggerError).toHaveBeenCalledWith(
        expect.stringContaining('invalid reply'),
      );
      loggerError.mockRestore();
    });
  });

  describe('button callbacks', () => {
    const callbackButtons = [
      { title: 'English', callbackData: 'settings:language:en' },
      { title: 'Русский', callbackData: 'settings:language:ru' },
    ];

    it('does not offer a button payload to a plugin without handlesCallbacks', async () => {
      const plugin = makePlugin('ping-only', true, 'pong');

      const service = createService(plugin as BotPlugin);
      await service.dispatchAndReply(
        'conv-1',
        user,
        'ping',
        'msg-in',
        'BUTTON',
      );

      // The payload matches the trigger, but the plugin never opted in.
      expect(plugin.canHandle).not.toHaveBeenCalled();
      expect(plugin.handle).not.toHaveBeenCalled();
      expect(prismaMock.messageCreate).not.toHaveBeenCalled();
      expect(prismaMock.taskUpdateMany).toHaveBeenCalledWith({
        where: { messageId: 'msg-in', status: BotPluginTaskStatus.PROCESSING },
        data: { status: BotPluginTaskStatus.DONE },
      });
    });

    it('offers a button payload to a plugin that opted in', async () => {
      const plugin = {
        ...makePlugin('settings', true, {
          text: 'Language changed',
          buttons: callbackButtons,
        }),
        handlesCallbacks: true,
      };

      const service = createService(plugin as BotPlugin);
      await service.dispatchAndReply(
        'conv-1',
        user,
        'settings:language:ru',
        'msg-in',
        'BUTTON',
      );

      expect(plugin.canHandle).toHaveBeenCalledWith(
        'settings:language:ru',
        'BUTTON',
      );
      expect(plugin.handle).toHaveBeenCalledWith({
        user,
        content: 'settings:language:ru',
        kind: 'BUTTON',
      });
    });

    it('stores the reply keyboard as a snapshot and publishes it', async () => {
      const plugin = {
        ...makePlugin('settings', true, {
          text: 'Settings',
          buttons: callbackButtons,
        }),
        handlesCallbacks: true,
      };
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-bot',
        content: 'Settings',
        createdAt: new Date('2024-01-01T00:00:00Z'),
      });

      const service = createService(plugin as BotPlugin);
      await service.dispatchAndReply(
        'conv-1',
        user,
        '/settings',
        'msg-in',
        'TEXT',
      );

      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: {
          conversationId: 'conv-1',
          senderRole: MessageSenderRole.BOT,
          content: 'Settings',
          buttons: callbackButtons,
          channel: 'WEB',
          botName: null,
          operatorEmail: null,
        },
      });
      expect(chatEventsMock.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          content: 'Settings',
          buttons: callbackButtons,
        }),
      );
    });

    it('normalizes the reply keyboard before storing it', async () => {
      const plugin = makePlugin('settings', true, {
        text: '  Settings  ',
        buttons: [
          { title: '  English ', callbackData: 'settings:language:en' },
        ],
      });

      const service = createService(plugin as BotPlugin);
      await service.dispatchAndReply('conv-1', user, '/settings', 'msg-in');

      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: {
          conversationId: 'conv-1',
          senderRole: MessageSenderRole.BOT,
          content: 'Settings',
          buttons: [{ title: 'English', callbackData: 'settings:language:en' }],
          channel: 'WEB',
          botName: null,
          operatorEmail: null,
        },
      });
    });

    it('sends nothing when the reply keyboard is invalid', async () => {
      const plugin = makePlugin('settings', true, {
        text: 'Settings',
        buttons: [
          { title: '', callbackData: 'settings:language:en' },
          { title: 'Too long', callbackData: 'x'.repeat(257) },
        ],
      });
      const loggerError = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => {});

      const service = createService(plugin as BotPlugin);
      await service.dispatchAndReply('conv-1', user, '/settings', 'msg-in');

      expect(prismaMock.messageCreate).not.toHaveBeenCalled();
      expect(chatEventsMock.publish).not.toHaveBeenCalled();
      expect(prismaMock.taskUpdateMany).toHaveBeenCalledWith({
        where: { messageId: 'msg-in', status: BotPluginTaskStatus.PROCESSING },
        data: { status: BotPluginTaskStatus.DONE },
      });
      expect(loggerError).toHaveBeenCalledWith(
        expect.stringContaining('invalid reply'),
      );
      loggerError.mockRestore();
    });

    it('sends nothing when the reply text is empty', async () => {
      const plugin = makePlugin('settings', true, '   ');
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});

      const service = createService(plugin as BotPlugin);
      await service.dispatchAndReply('conv-1', user, '/settings', 'msg-in');

      expect(prismaMock.messageCreate).not.toHaveBeenCalled();
      expect(chatEventsMock.publish).not.toHaveBeenCalled();
    });

    it('restores the button kind when the recovery sweep redispatches a task', async () => {
      const buttonTask = {
        ...pendingTask,
        message: {
          ...pendingTask.message,
          content: 'settings:language:ru',
          kind: 'BUTTON',
        },
      };
      prismaMock.taskUpdateMany.mockResolvedValueOnce({ count: 0 });
      prismaMock.taskFindMany.mockResolvedValue([buttonTask]);
      prismaMock.conversationFindUnique.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.userFindUnique.mockResolvedValue(user);

      const settings = {
        ...makePlugin('settings', true, {
          text: 'Язык изменён',
          buttons: callbackButtons,
        }),
        handlesCallbacks: true,
      };
      const pingOnly = makePlugin('ping-only', true, 'pong');

      const service = createService(
        pingOnly as BotPlugin,
        settings as BotPlugin,
      );
      await service.runRecoverySweep();

      // The click is redispatched as a button, so the opt-in plugin gets it.
      expect(settings.handle).toHaveBeenCalledWith({
        user,
        content: 'settings:language:ru',
        kind: 'BUTTON',
      });
      expect(pingOnly.handle).not.toHaveBeenCalled();
    });
  });

  describe('runRecoverySweep', () => {
    it('dispatches a pending task restored from the database', async () => {
      prismaMock.taskUpdateMany.mockResolvedValueOnce({ count: 0 });
      prismaMock.taskFindMany.mockResolvedValue([pendingTask]);
      prismaMock.conversationFindUnique.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.userFindUnique.mockResolvedValue(user);

      const service = createService(
        makePlugin('echo', true, 'pong') as BotPlugin,
      );
      await service.runRecoverySweep();

      expect(prismaMock.taskFindMany).toHaveBeenCalledWith({
        where: { status: BotPluginTaskStatus.PENDING },
        include: { message: true },
        orderBy: { createdAt: 'asc' },
      });
      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: {
          conversationId: 'conv-1',
          senderRole: MessageSenderRole.BOT,
          content: 'pong',
          channel: 'WEB',
          botName: null,
          operatorEmail: null,
        },
      });
      expect(chatEventsMock.publish).toHaveBeenCalled();
    });

    it('routes the reply through the restored trigger channel snapshot', async () => {
      prismaMock.taskUpdateMany.mockResolvedValueOnce({ count: 0 });
      prismaMock.taskFindMany.mockResolvedValue([
        {
          ...pendingTask,
          message: { ...pendingTask.message, channel: 'TELEGRAM' },
        },
      ]);
      prismaMock.conversationFindUnique.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.userFindUnique.mockResolvedValue(user);

      const service = createService(
        makePlugin('echo', true, 'pong') as BotPlugin,
      );
      await service.runRecoverySweep();

      expect(messageChannelMock.resolveDelivery).toHaveBeenCalledWith(
        'TELEGRAM',
        user,
      );
    });

    it('reopens a stale PROCESSING task before dispatching pending ones', async () => {
      prismaMock.taskUpdateMany.mockResolvedValueOnce({ count: 1 });
      prismaMock.taskFindMany.mockResolvedValue([pendingTask]);
      prismaMock.conversationFindUnique.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.userFindUnique.mockResolvedValue(user);

      const service = createService(
        makePlugin('echo', true, 'pong') as BotPlugin,
      );
      await service.runRecoverySweep();

      expect(prismaMock.taskUpdateMany).toHaveBeenCalledWith({
        where: {
          status: BotPluginTaskStatus.PROCESSING,
          updatedAt: { lt: expect.any(Date) },
        },
        data: { status: BotPluginTaskStatus.PENDING },
      });
      expect(chatEventsMock.publish).toHaveBeenCalled();
    });

    it('does not touch DONE tasks (they are never selected as pending)', async () => {
      prismaMock.taskUpdateMany.mockResolvedValueOnce({ count: 0 });
      prismaMock.taskFindMany.mockResolvedValue([]);

      const service = createService(
        makePlugin('echo', true, 'pong') as BotPlugin,
      );
      await service.runRecoverySweep();

      expect(prismaMock.messageCreate).not.toHaveBeenCalled();
      expect(chatEventsMock.publish).not.toHaveBeenCalled();
      // Only the stale-reopen update happened
      expect(prismaMock.taskUpdateMany).toHaveBeenCalledTimes(1);
    });

    it('closes the task without dispatch when the conversation owner is gone', async () => {
      prismaMock.taskUpdateMany.mockResolvedValueOnce({ count: 0 });
      prismaMock.taskFindMany.mockResolvedValue([pendingTask]);
      prismaMock.conversationFindUnique.mockResolvedValue(null);

      const service = createService(
        makePlugin('echo', true, 'pong') as BotPlugin,
      );
      await service.runRecoverySweep();

      expect(prismaMock.messageCreate).not.toHaveBeenCalled();
      expect(chatEventsMock.publish).not.toHaveBeenCalled();
      expect(prismaMock.taskUpdateMany).toHaveBeenCalledWith({
        where: { id: 'task-1', status: BotPluginTaskStatus.PENDING },
        data: { status: BotPluginTaskStatus.DONE },
      });
    });

    it('does not run two sweeps concurrently', async () => {
      let releaseFindMany: (tasks: unknown[]) => void = () => {};
      prismaMock.taskUpdateMany.mockResolvedValueOnce({ count: 0 });
      prismaMock.taskFindMany.mockReturnValue(
        new Promise((resolve) => {
          releaseFindMany = resolve;
        }),
      );

      const service = createService(
        makePlugin('echo', true, 'pong') as BotPlugin,
      );
      const first = service.runRecoverySweep();
      const second = service.runRecoverySweep();

      releaseFindMany([pendingTask]);
      await Promise.all([first, second]);

      expect(prismaMock.taskFindMany).toHaveBeenCalledTimes(1);
    });
  });

  describe('lifecycle', () => {
    it('sweeps on bootstrap and on every interval tick, stops on destroy', async () => {
      vi.useFakeTimers();
      try {
        const service = createService(
          makePlugin('echo', true, 'pong') as BotPlugin,
        );
        const sweep = vi
          .spyOn(
            service as unknown as { runRecoverySweep: () => Promise<void> },
            'runRecoverySweep',
          )
          .mockResolvedValue(undefined);

        service.onApplicationBootstrap();
        expect(sweep).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(30_000);
        expect(sweep).toHaveBeenCalledTimes(2);

        service.onModuleDestroy();
        await vi.advanceTimersByTimeAsync(30_000);
        expect(sweep).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
