/** Full snapshot of the quoted message carried on a BOT reply event. */
export interface MessageReplySnapshot {
  id: string;
  senderRole: 'USER' | 'BOT';
  content: string;
  channel: 'WEB' | 'TELEGRAM' | null;
  telegramMessageId: number | null;
}
