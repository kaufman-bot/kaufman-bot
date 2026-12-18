import { CommonModule } from '@angular/common';
import {
  AfterViewChecked,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  OnDestroy,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { SessionService } from '../../session.service';
import {
  channelBadgeOf,
  identityClassOf,
  senderLabelOf,
} from '../../utils/message-identity';
import {
  buildChatViewItems,
  messagesForView,
  type ChatViewId,
} from './chat-views';
import {
  ChatMessage,
  ChatService,
  ChatStreamEvent,
  KeyboardButton,
} from './chat.service';

@Component({
  selector: 'app-chat',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="chat-shell">
      <aside class="chat-sidebar">
        <ul class="view-list">
          @for (item of viewItems(); track item.id) {
            <li>
              <button
                type="button"
                class="view-item"
                [class.active]="item.id === selectedView()"
                (click)="selectView(item.id)"
              >
                {{ item.label }}
              </button>
            </li>
          }
        </ul>
      </aside>

      <div class="chat-container">
        <header class="chat-header">
          <h1>Чат с ботом</h1>
          <span class="status" [class.connected]="chatService.connected()">
            {{ chatService.connected() ? 'Подключено' : 'Отключено' }}
          </span>
        </header>

        <div class="messages" #messagesContainer>
          @if (visibleMessages().length === 0) {
            <p class="empty">{{ emptyStateText() }}</p>
          }
          @for (msg of visibleMessages(); track msg.id) {
            <div
              class="message"
              [ngClass]="identityClass(msg)"
              [class.user]="msg.senderRole === 'USER'"
              [class.bot]="msg.senderRole === 'BOT'"
            >
              <span class="sender">{{ senderLabel(msg) }}</span>
              @if (msg.replyTo; as quote) {
                <div class="quote">
                  <span class="quote-sender">{{
                    quote.senderRole === 'USER' ? 'Пользователь' : 'Бот'
                  }}</span>
                  <span class="quote-content">{{ quote.content }}</span>
                </div>
              }
              <span class="content">{{ msg.content }}</span>
              @if (
                msg.senderRole === 'BOT' && msg.buttons && msg.buttons.length
              ) {
                <div class="keyboard" role="group">
                  @for (btn of msg.buttons; track btn.callbackData) {
                    <button
                      type="button"
                      class="keyboard-button"
                      (click)="onButtonPress(btn)"
                    >
                      {{ btn.title }}
                    </button>
                  }
                </div>
              }
              @if (channelBadge(msg); as badge) {
                <span class="channel-badge">{{ badge }}</span>
              }
              @if (msg.deliveryNotice) {
                <span class="delivery-notice">{{ msg.deliveryNotice }}</span>
              }
              <span class="time">{{ formatTime(msg.createdAt) }}</span>
            </div>
          }
        </div>

        <form class="input-form" (ngSubmit)="onSend()">
          <input
            type="text"
            [(ngModel)]="inputText"
            name="message"
            placeholder="Введите сообщение..."
            [disabled]="sending() || isTelegramViewSelected()"
            autocomplete="off"
          />
          <button
            type="submit"
            [disabled]="
              sending() || isTelegramViewSelected() || !inputText.trim()
            "
          >
            {{ sending() ? 'Отправка...' : 'Отправить' }}
          </button>
        </form>
        @if (isTelegramViewSelected()) {
          <p class="input-hint">
            Эта переписка пополняется из Telegram — напишите боту в Telegram.
          </p>
        }
      </div>
    </div>
  `,
  styles: [
    `
      .chat-shell {
        display: flex;
        gap: 1rem;
        height: calc(100vh - 120px);
        max-width: 1000px;
        margin: 0 auto;
        padding: 1rem;
      }
      .chat-sidebar {
        flex-shrink: 0;
        width: 230px;
        overflow-y: auto;
        border-right: 1px solid #ddd;
        padding-right: 1rem;
      }
      .view-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
      }
      .view-item {
        display: block;
        width: 100%;
        padding: 0.5rem 0.75rem;
        background: none;
        color: #333;
        border: none;
        border-radius: 8px;
        cursor: pointer;
        font-size: 0.95rem;
        text-align: left;
      }
      .view-item:hover {
        background: #f0f0f0;
      }
      .view-item.active {
        background: #1976d2;
        color: white;
      }
      .chat-container {
        display: flex;
        flex-direction: column;
        flex: 1;
        min-width: 0;
        height: 100%;
        padding: 1rem;
      }
      .input-hint {
        margin: 0.5rem 0 0;
        font-size: 0.85rem;
        color: #999;
      }
      .chat-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        border-bottom: 1px solid #ddd;
        padding-bottom: 0.5rem;
      }
      h1 {
        margin: 0;
        font-size: 1.5rem;
        color: #333;
      }
      .status {
        font-size: 0.85rem;
        color: #999;
      }
      .status.connected {
        color: #2e7d32;
      }
      .messages {
        flex: 1;
        overflow-y: auto;
        padding: 1rem 0;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
      }
      .empty {
        text-align: center;
        color: #999;
        margin: auto;
      }
      .message {
        max-width: 70%;
        padding: 0.5rem 0.75rem;
        border-radius: 12px;
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
      }
      .message.user {
        align-self: flex-end;
        background: var(--msg-deep, #1976d2);
        color: white;
      }
      .message.bot {
        align-self: flex-start;
        background: var(--msg-tint, #f0f0f0);
        color: #333;
        border-left: 4px solid var(--msg-accent, transparent);
      }
      .sender {
        font-size: 0.75rem;
        opacity: 0.8;
      }
      .content {
        word-break: break-word;
      }
      .quote {
        border-left: 3px solid rgba(0, 0, 0, 0.25);
        border-radius: 4px;
        background: rgba(0, 0, 0, 0.06);
        padding: 0.25rem 0.5rem;
        font-size: 0.8rem;
        display: flex;
        flex-direction: column;
        gap: 0.1rem;
      }
      .quote-sender {
        font-size: 0.7rem;
        font-weight: 600;
        opacity: 0.85;
      }
      .quote-content {
        word-break: break-word;
      }
      .channel-badge {
        font-size: 0.7rem;
        opacity: 0.75;
      }
      .delivery-notice {
        font-size: 0.8rem;
        font-style: italic;
        color: #b26a00;
      }
      .time {
        font-size: 0.7rem;
        opacity: 0.6;
        align-self: flex-end;
      }
      .keyboard {
        display: flex;
        flex-wrap: wrap;
        gap: 0.4rem;
        margin-top: 0.4rem;
      }
      .keyboard-button {
        padding: 0.4rem 0.75rem;
        background: #ffffff;
        color: #1976d2;
        border: 1px solid #1976d2;
        border-radius: 6px;
        cursor: pointer;
        font-size: 0.9rem;
      }
      .keyboard-button:hover {
        background: #e3f2fd;
      }
      .keyboard-button:active {
        background: #bbdefb;
      }
      .input-form {
        display: flex;
        gap: 0.5rem;
        padding-top: 0.5rem;
        border-top: 1px solid #ddd;
      }
      .input-form input {
        flex: 1;
        padding: 0.75rem;
        border: 1px solid #ccc;
        border-radius: 8px;
        font-size: 1rem;
      }
      .input-form button {
        padding: 0.75rem 1.5rem;
        background: #1976d2;
        color: white;
        border: none;
        border-radius: 8px;
        cursor: pointer;
        font-size: 1rem;
      }
      .input-form button:disabled {
        background: #ccc;
        cursor: not-allowed;
      }
    `,
  ],
})
export class ChatComponent implements OnInit, OnDestroy, AfterViewChecked {
  chatService = inject(ChatService);
  private readonly session = inject(SessionService);

  inputText = '';
  sending = signal(false);

  /** Selected conversation view in the sidebar (the whole dialog first). */
  readonly selectedView = signal<ChatViewId>('all');
  readonly viewItems = computed(() =>
    buildChatViewItems(
      this.chatService.messages(),
      this.session.profile()?.user.telegramBotName,
    ),
  );
  readonly visibleMessages = computed(() =>
    messagesForView(this.chatService.messages(), this.selectedView()),
  );
  readonly isTelegramViewSelected = computed(() =>
    this.selectedView().startsWith('telegram:'),
  );
  readonly emptyStateText = computed(() =>
    this.selectedView() === 'all'
      ? 'Нет сообщений. Напишите боту!'
      : 'В этой переписке пока нет сообщений.',
  );

  messagesContainer =
    viewChild<ElementRef<HTMLDivElement>>('messagesContainer');
  private streamSub: Subscription | null = null;
  private shouldScroll = true;

  /**
   * When the SSE stream reconnects after a drop (e.g. a backend restart),
   * messages delivered while disconnected are missing from the local list —
   * reload the history so nothing appears lost.
   */
  private readonly refreshOnReconnect = effect(() => {
    if (this.chatService.reconnected() > 0) {
      this.reloadHistory();
    }
  });

  ngOnInit(): void {
    // Load history first
    this.reloadHistory();

    // Connect to SSE stream for real-time updates
    this.streamSub = this.chatService.connectStream().subscribe({
      next: (event) => this.handleStreamEvent(event),
    });
  }

  ngOnDestroy(): void {
    this.streamSub?.unsubscribe();
    this.chatService.disconnectStream();
  }

  ngAfterViewChecked(): void {
    if (this.shouldScroll) {
      this.scrollToBottom();
      this.shouldScroll = false;
    }
  }

  onSend(): void {
    const content = this.inputText.trim();
    // Telegram views are read-only in the web UI: a send from here would be
    // recorded with channel=WEB and land in the wrong thread (design D6).
    if (!content || this.sending() || this.isTelegramViewSelected()) return;

    this.sending.set(true);
    this.chatService.sendMessage(content).subscribe({
      next: (msg) => {
        if (msg) {
          // Message already added via SSE, but ensure it's in the list
          const current = this.chatService.messages();
          if (!current.find((m) => m.id === msg.id)) {
            this.chatService.messages.set([...current, msg]);
          }
        }
        this.inputText = '';
        this.sending.set(false);
        this.shouldScroll = true;
      },
      error: () => {
        this.sending.set(false);
      },
    });
  }

  /** Switches the sidebar view; the message list follows via signals. */
  selectView(id: ChatViewId): void {
    if (this.selectedView() === id) return;
    this.selectedView.set(id);
    this.shouldScroll = true;
  }

  formatTime(isoString: string): string {
    try {
      const date = new Date(isoString);
      if (isNaN(date.getTime())) return '';
      return date.toLocaleTimeString('ru-RU', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  }

  /** Shared bubble color: stable per bot / operator identity. */
  identityClass(msg: ChatMessage): string {
    return identityClassOf(msg);
  }

  /**
   * Channel badge under the message (own — sent from; replies — shown only
   * when the reply actually reached Telegram, none for web-only ones); null
   * for messages recorded before the channel snapshot existed.
   */
  channelBadge(msg: ChatMessage): string | null {
    return channelBadgeOf(msg, 'chat');
  }

  /** Sender caption: “Вы” for the user, operator email (else “Бот”). */
  senderLabel(msg: ChatMessage): string {
    return senderLabelOf(msg, 'chat');
  }

  /**
   * Reports a button press to the backend. Deliberately does NOT append
   * anything to `chatService.messages()` — the backend filters `kind=BUTTON`
   * events out of the user's SSE and excludes them from the user's own
   * history, so appending the response locally would be the exact echo the
   * specs forbid. The click is a quiet operator-visible trace.
   */
  onButtonPress(btn: KeyboardButton): void {
    this.chatService.sendButtonCallback(btn.callbackData).subscribe();
  }

  private handleStreamEvent(event: ChatStreamEvent): void {
    const current = this.chatService.messages();
    // A delivery-failure event (design D13) describes an already-known bot
    // message: the friendly notice is attached to the existing bubble, no
    // new bubble is added. An event for a message the client does not have
    // yet is dropped — the next history reload delivers the flagged row.
    if (event.deliveryNotice) {
      const idx = current.findIndex((m) => m.id === event.messageId);
      if (idx >= 0) {
        const next = [...current];
        next[idx] = { ...next[idx], deliveryNotice: event.deliveryNotice };
        this.chatService.messages.set(next);
      }
      return;
    }
    // An edit event rewrites an existing bot message in place (design D12):
    // the bubble content is replaced by messageId, no new bubble is added.
    // An edit for a message the client does not have yet is dropped — the
    // next history reload delivers the final (edited) content.
    if (event.edited) {
      const idx = current.findIndex((m) => m.id === event.messageId);
      if (idx >= 0) {
        const next = [...current];
        next[idx] = {
          ...next[idx],
          content: event.content,
          buttons: event.buttons ?? null,
        };
        this.chatService.messages.set(next);
      }
      return;
    }

    const newMsg: ChatMessage = {
      id: event.messageId,
      conversationId: event.conversationId,
      senderRole: event.senderRole,
      content: event.content,
      buttons: event.buttons ?? null,
      channel: event.channel ?? null,
      botName: event.botName ?? null,
      operatorEmail: event.operatorEmail ?? null,
      replyTo: event.replyTo ?? null,
      deliveredTo: event.deliveredTo ?? [],
      deliveryNotice: event.deliveryNotice ?? null,
      readAt: null,
      createdAt: event.createdAt,
    };

    // Avoid duplicates
    if (!current.find((m) => m.id === newMsg.id)) {
      this.chatService.messages.set([...current, newMsg]);
      this.shouldScroll = true;
    }
  }

  private reloadHistory(): void {
    this.chatService.loadHistory().subscribe((messages) => {
      this.chatService.messages.set(messages);
      this.shouldScroll = true;
    });
  }

  private scrollToBottom(): void {
    const el = this.messagesContainer();
    if (el) {
      el.nativeElement.scrollTop = el.nativeElement.scrollHeight;
    }
  }
}
