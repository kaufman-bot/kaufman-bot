import type { KeyboardButtonDto } from '../../crud/dto/keyboard.dto.js';
import type { MessageReplySnapshot } from './message-reply-snapshot.interface.js';

/**
 * Shape of a chat event published through the bus. The `conversationId`
 * identifies the dialogue the message belongs to; consumers filter by it.
 *
 * `kind` distinguishes ordinary messages (`TEXT`, default when omitted by
 * a legacy publisher) from button callbacks (`BUTTON`). The user-side SSE
 * stream suppresses `BUTTON` events so a click does not echo back into the
 * clicking user's own chat. The operator console keeps them and renders
 * them as ordinary USER messages.
 *
 * `buttons` is the inline keyboard attached to a BOT message. Null/omitted
 * for text-only replies and for USER messages.
 *
 * `channel`/`botName`/`operatorEmail` mirror the persisted snapshot on the
 * message: for USER events they describe where the user wrote from, for BOT
 * events where the reply was delivered (and which operator replied), see
 * design D2. Null when unknown (e.g. legacy messages).
 *
 * `replyTo` is the full snapshot of the message a BOT reply quotes (design
 * D2): its channel and Telegram message_id let the bridge send the reply
 * with `reply_to_message_id`. Null/omitted for replies without a quote and
 * for USER messages; SSE mappers strip it to the {id, senderRole, content}
 * subset exposed in the DTOs.
 *
 * `edited` marks an edit-in-place event (design D12): the reply rewrote the
 * latest BOT message of the conversation instead of creating a new one, so
 * consumers replace the bubble content by `messageId` rather than appending.
 * Omitted for ordinary messages.
 */
export interface ChatEvent {
  conversationId: string;
  messageId: string;
  senderRole: 'USER' | 'BOT';
  content: string;
  createdAt: string;
  kind?: 'TEXT' | 'BUTTON';
  buttons?: KeyboardButtonDto[] | null;
  channel?: 'WEB' | 'TELEGRAM' | null;
  botName?: string | null;
  operatorEmail?: string | null;
  replyTo?: MessageReplySnapshot | null;
  edited?: boolean;
}
