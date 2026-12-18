import {
  buildChatViewItems,
  isMessageVisibleInView,
  messageThreadId,
  messagesForView,
  telegramThreadNamesOf,
  type ChannelSnapshotLike,
} from './chat-views';

const msg = (overrides: Partial<ChannelSnapshotLike>): ChannelSnapshotLike => ({
  channel: null,
  botName: null,
  ...overrides,
});

describe('messageThreadId', () => {
  it('maps a WEB message to the mock bot web view', () => {
    expect(messageThreadId({ channel: 'WEB', botName: null })).toBe('web');
  });

  it('maps a TELEGRAM message to its bot thread by the snapshot name', () => {
    expect(
      messageThreadId({ channel: 'TELEGRAM', botName: 'Support Bot' }),
    ).toBe('telegram:Support Bot');
  });

  it('maps messages without a channel snapshot to no thread', () => {
    expect(messageThreadId({ channel: null, botName: null })).toBeNull();
  });

  it('maps a TELEGRAM message with a blank bot name to no thread', () => {
    expect(messageThreadId({ channel: 'TELEGRAM', botName: '  ' })).toBeNull();
  });
});

describe('isMessageVisibleInView / messagesForView', () => {
  const webUser = msg({ channel: 'WEB', botName: null });
  const supportReply = msg({ channel: 'TELEGRAM', botName: 'Support Bot' });
  const salesReply = msg({ channel: 'TELEGRAM', botName: 'Sales Bot' });
  const legacy = msg({ channel: null, botName: null });
  const dialog = [webUser, supportReply, salesReply, legacy];

  it('shows everything in «Вся переписка», including legacy messages', () => {
    for (const message of dialog) {
      expect(isMessageVisibleInView(message, 'all')).toBe(true);
    }
    expect(messagesForView(dialog, 'all')).toEqual(dialog);
  });

  it('shows only web messages in the mock bot view', () => {
    expect(messagesForView(dialog, 'web')).toEqual([webUser]);
  });

  it('isolates a bot view by its snapshot name', () => {
    expect(messagesForView(dialog, 'telegram:Support Bot')).toEqual([
      supportReply,
    ]);
    expect(messagesForView(dialog, 'telegram:Sales Bot')).toEqual([salesReply]);
  });

  it('hides legacy messages from every bot and web view', () => {
    expect(isMessageVisibleInView(legacy, 'web')).toBe(false);
    expect(isMessageVisibleInView(legacy, 'telegram:Support Bot')).toBe(false);
  });

  it('keeps the dialog order inside a view', () => {
    const first = msg({ channel: 'TELEGRAM', botName: 'Support Bot' });
    const second = msg({ channel: 'TELEGRAM', botName: 'Support Bot' });
    expect(messagesForView([second, first], 'telegram:Support Bot')).toEqual([
      second,
      first,
    ]);
  });
});

describe('telegramThreadNamesOf', () => {
  it('collects distinct bot names in order of first appearance', () => {
    const dialog = [
      msg({ channel: 'TELEGRAM', botName: 'Support Bot' }),
      msg({ channel: 'WEB', botName: null }),
      msg({ channel: 'TELEGRAM', botName: 'Sales Bot' }),
      msg({ channel: 'TELEGRAM', botName: 'Support Bot' }),
    ];
    expect(telegramThreadNamesOf(dialog)).toEqual(['Support Bot', 'Sales Bot']);
  });

  it('trims names and skips blank or missing ones', () => {
    const dialog = [
      msg({ channel: 'TELEGRAM', botName: '  Support Bot  ' }),
      msg({ channel: 'TELEGRAM', botName: '   ' }),
      msg({ channel: 'TELEGRAM', botName: null }),
      msg({ channel: 'WEB', botName: 'ignored-for-web' }),
    ];
    expect(telegramThreadNamesOf(dialog)).toEqual(['Support Bot']);
  });
});

describe('buildChatViewItems', () => {
  it('always lists «Вся переписка» first and «Мок-сервер бот» second', () => {
    const items = buildChatViewItems([], null);
    expect(items.map((item) => item.id)).toEqual(['all', 'web']);
    expect(items.map((item) => item.label)).toEqual([
      'Вся переписка',
      'Мок-сервер бот',
    ]);
  });

  it('adds one entry per telegram bot seen in the history', () => {
    const dialog = [
      msg({ channel: 'TELEGRAM', botName: 'Support Bot' }),
      msg({ channel: 'TELEGRAM', botName: 'Sales Bot' }),
    ];
    expect(buildChatViewItems(dialog, null).map((item) => item.id)).toEqual([
      'all',
      'web',
      'telegram:Support Bot',
      'telegram:Sales Bot',
    ]);
  });

  it('appends the assigned profile bot even without messages', () => {
    const items = buildChatViewItems([], 'Assigned Bot');
    expect(items.map((item) => item.id)).toEqual([
      'all',
      'web',
      'telegram:Assigned Bot',
    ]);
    expect(items[2].label).toBe('Assigned Bot');
  });

  it('does not duplicate an assigned bot already present in the history', () => {
    const dialog = [msg({ channel: 'TELEGRAM', botName: 'Support Bot' })];
    expect(
      buildChatViewItems(dialog, 'Support Bot').map((item) => item.id),
    ).toEqual(['all', 'web', 'telegram:Support Bot']);
  });

  it('ignores a blank assigned bot name', () => {
    expect(buildChatViewItems([], '   ').map((item) => item.id)).toEqual([
      'all',
      'web',
    ]);
  });
});
