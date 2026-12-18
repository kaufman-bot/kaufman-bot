/**
 * Conversation views shown in the `/chat` sidebar. A view is either the
 * whole dialog («Вся переписка»), the web channel with the mock-server bot,
 * or one Telegram bot's thread keyed by the bot name recorded in the
 * message channel snapshot (design D2 of add-chat-sidebar-bot-views).
 */
export type ChatViewId = 'all' | 'web' | `telegram:${string}`;

/** Channel snapshot fields the view rules need (subset of ChatMessage). */
export interface ChannelSnapshotLike {
  channel: 'WEB' | 'TELEGRAM' | null;
  botName: string | null;
}

/** Sidebar entry: which view it opens and what it is captioned with. */
export interface ChatViewItem {
  id: ChatViewId;
  kind: 'all' | 'web' | 'telegram';
  label: string;
}

/**
 * Thread a message belongs to, per its channel snapshot: `WEB` → the mock
 * bot's web view; `TELEGRAM` with a bot name → that bot's view. Messages
 * recorded before the snapshot existed (`channel === null`) belong to no
 * thread and stay visible only in «Вся переписка» (design D2). A BOT reply
 * takes the channel it was delivered through — per the delivery design the
 * reply follows its trigger's channel, so the snapshot names the bot that
 * handled this piece of the dialog; `deliveredTo` lists delivery copies and
 * deliberately does NOT spread the message across other threads.
 */
export function messageThreadId(
  message: ChannelSnapshotLike,
): ChatViewId | null {
  if (message.channel === 'WEB') {
    return 'web';
  }
  if (message.channel === 'TELEGRAM') {
    const botName = message.botName?.trim();
    if (botName) {
      return `telegram:${botName}`;
    }
  }
  return null;
}

/**
 * Whether the message shows up in the given view: «Вся переписка» shows
 * everything (current page behavior), a bot/web view shows only its own
 * thread.
 */
export function isMessageVisibleInView(
  message: ChannelSnapshotLike,
  view: ChatViewId,
): boolean {
  if (view === 'all') {
    return true;
  }
  const thread = messageThreadId(message);
  return thread !== null && thread === view;
}

/** Filters the dialog for display in the given view, preserving order. */
export function messagesForView<T extends ChannelSnapshotLike>(
  messages: T[],
  view: ChatViewId,
): T[] {
  return messages.filter((message) => isMessageVisibleInView(message, view));
}

/**
 * Telegram bot names seen in the dialog, in order of first appearance.
 * The name is the thread key (the only bot identity in the snapshot);
 * blanks are skipped.
 */
export function telegramThreadNamesOf(
  messages: ChannelSnapshotLike[],
): string[] {
  const names: string[] = [];
  for (const message of messages) {
    if (message.channel !== 'TELEGRAM') {
      continue;
    }
    const botName = message.botName?.trim();
    if (botName && !names.includes(botName)) {
      names.push(botName);
    }
  }
  return names;
}

/**
 * Sidebar items: «Вся переписка» (the default view) and «Мок-сервер бот»
 * are always present; one entry per Telegram bot seen in the history, plus
 * the bot assigned to the user's profile even when no conversation with it
 * exists yet (design D3). The assigned name never duplicates a history one.
 */
export function buildChatViewItems(
  messages: ChannelSnapshotLike[],
  assignedBotName: string | null | undefined,
): ChatViewItem[] {
  const items: ChatViewItem[] = [
    { id: 'all', kind: 'all', label: 'Вся переписка' },
    { id: 'web', kind: 'web', label: 'Мок-сервер бот' },
  ];

  const names = telegramThreadNamesOf(messages);
  const assigned = assignedBotName?.trim();
  if (assigned && !names.includes(assigned)) {
    names.push(assigned);
  }
  for (const name of names) {
    items.push({ id: `telegram:${name}`, kind: 'telegram', label: name });
  }
  return items;
}
