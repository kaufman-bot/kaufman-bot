import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import {
  ComponentFixture,
  fakeAsync,
  TestBed,
  tick,
} from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, Subject } from 'rxjs';
import { AuthProfile, SessionService } from '../../session.service';
import { ChatComponent } from './chat.component';
import { ChatMessage, ChatService, ChatStreamEvent } from './chat.service';

describe('ChatComponent', () => {
  let component: ChatComponent;
  let fixture: ComponentFixture<ChatComponent>;
  let chatService: ChatService;
  let session: SessionService;
  let httpMock: HttpTestingController;

  const mockMessages: ChatMessage[] = [
    {
      id: '1',
      conversationId: 'conv1',
      senderRole: 'USER',
      content: 'Hello',
      buttons: null,
      channel: 'WEB',
      botName: null,
      operatorEmail: null,
      replyTo: null,
      deliveredTo: ['WEB'],
      deliveryNotice: null,
      readAt: null,
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: '2',
      conversationId: 'conv1',
      senderRole: 'BOT',
      content: 'Hi there!',
      buttons: null,
      channel: 'WEB',
      botName: null,
      operatorEmail: null,
      replyTo: null,
      deliveredTo: ['WEB'],
      deliveryNotice: null,
      readAt: null,
      createdAt: '2026-01-01T00:01:00Z',
    },
  ];

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ChatComponent],
      providers: [
        ChatService,
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });

    fixture = TestBed.createComponent(ChatComponent);
    component = fixture.componentInstance;
    chatService = TestBed.inject(ChatService);
    session = TestBed.inject(SessionService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // Clean up any pending HTTP requests
    try {
      const reqs = httpMock.match(() => true);
      reqs.forEach((r) => r.flush([]));
    } catch {
      // No pending requests
    }
    httpMock.verify();
    chatService.disconnectStream();
    localStorage.removeItem('kaufman_bot_api_key');
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should load history on init', () => {
    fixture.detectChanges(); // triggers ngOnInit

    const req = httpMock.expectOne('/api/v1/chat/messages');
    req.flush(mockMessages);

    expect(chatService.messages().length).toBe(2);
    expect(chatService.messages()[0].content).toBe('Hello');
  });

  it('should render messages from history', fakeAsync(() => {
    fixture.detectChanges();

    const req = httpMock.expectOne('/api/v1/chat/messages');
    req.flush(mockMessages);
    tick();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const messageElements = compiled.querySelectorAll('.message');
    expect(messageElements.length).toBe(2);

    // First message is USER
    expect(messageElements[0].classList.contains('user')).toBe(true);
    expect(messageElements[0].querySelector('.content')?.textContent).toContain(
      'Hello',
    );

    // Second message is BOT
    expect(messageElements[1].classList.contains('bot')).toBe(true);
    expect(messageElements[1].querySelector('.content')?.textContent).toContain(
      'Hi there!',
    );
  }));

  it('should show empty message when no history', fakeAsync(() => {
    fixture.detectChanges();

    const req = httpMock.expectOne('/api/v1/chat/messages');
    req.flush([]);
    tick();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.empty')).toBeTruthy();
  }));

  it('should send message and clear input', fakeAsync(() => {
    fixture.detectChanges();

    const req = httpMock.expectOne('/api/v1/chat/messages');
    req.flush(mockMessages);
    tick();
    fixture.detectChanges();

    component.inputText = '  New message  ';
    component.onSend();

    const sendReq = httpMock.expectOne('/api/v1/chat/messages');
    expect(sendReq.request.method).toBe('POST');
    expect(sendReq.request.body).toEqual({ content: 'New message' });

    const sentMsg: ChatMessage = {
      id: '3',
      conversationId: 'conv1',
      senderRole: 'USER',
      content: 'New message',
      buttons: null,
      channel: 'WEB',
      botName: null,
      operatorEmail: null,
      replyTo: null,
      deliveredTo: ['WEB'],
      deliveryNotice: null,
      readAt: null,
      createdAt: '2026-01-01T00:02:00Z',
    };
    sendReq.flush(sentMsg, { status: 201, statusText: 'Created' });
    tick();

    expect(component.inputText).toBe('');
    expect(component.sending()).toBe(false);
  }));

  it('should not send empty message', () => {
    fixture.detectChanges();
    httpMock.expectOne('/api/v1/chat/messages').flush(mockMessages);

    component.inputText = '   ';
    component.onSend();

    // No POST request should be made
    httpMock.expectNone('/api/v1/chat/messages');
  });

  it('should add SSE stream event to messages', fakeAsync(() => {
    // Use a Subject so we control when the SSE event is emitted
    const streamSubject = new Subject<ChatStreamEvent>();
    jest
      .spyOn(chatService, 'connectStream')
      .mockReturnValue(streamSubject.asObservable());

    fixture.detectChanges();

    // Flush history first
    const req = httpMock.expectOne('/api/v1/chat/messages');
    req.flush(mockMessages);
    tick();
    fixture.detectChanges();

    expect(chatService.messages().length).toBe(2);

    // Now emit SSE event
    const streamEvent: ChatStreamEvent = {
      messageId: 'sse-1',
      conversationId: 'conv1',
      senderRole: 'BOT',
      content: 'Bot reply via SSE',
      channel: 'WEB',
      botName: null,
      operatorEmail: null,
      createdAt: '2026-01-01T00:03:00Z',
    };
    streamSubject.next(streamEvent);
    tick();
    fixture.detectChanges();

    // The SSE event should have been added
    expect(chatService.messages().length).toBe(3);
    expect(chatService.messages()[2].content).toBe('Bot reply via SSE');
    expect(chatService.messages()[2].senderRole).toBe('BOT');
  }));

  it('should not duplicate messages from SSE', fakeAsync(() => {
    // Start with one message
    const existingMsg = mockMessages[0];
    jest.spyOn(chatService, 'connectStream').mockReturnValue(
      of({
        messageId: existingMsg.id, // Same ID as existing
        conversationId: 'conv1',
        senderRole: 'USER',
        content: existingMsg.content,
        channel: 'WEB',
        botName: null,
        operatorEmail: null,
        createdAt: existingMsg.createdAt,
      }),
    );

    fixture.detectChanges();
    const req = httpMock.expectOne('/api/v1/chat/messages');
    req.flush([existingMsg]);
    tick();
    fixture.detectChanges();

    // Should still be 1, not 2
    expect(chatService.messages().length).toBe(1);
  }));

  it('should replace the bubble in place on an edit event without adding a duplicate', fakeAsync(() => {
    const streamSubject = new Subject<ChatStreamEvent>();
    jest
      .spyOn(chatService, 'connectStream')
      .mockReturnValue(streamSubject.asObservable());

    fixture.detectChanges();
    httpMock.expectOne('/api/v1/chat/messages').flush(mockMessages);
    tick();
    fixture.detectChanges();
    expect(chatService.messages().length).toBe(2);

    // The wizard screen is rewritten in place (design D12): same message id,
    // new text and buttons, the list length stays unchanged.
    streamSubject.next({
      messageId: '2',
      conversationId: 'conv1',
      senderRole: 'BOT',
      content: 'Step 2/6: Куда едем?',
      buttons: [{ title: 'Тверь', callbackData: 'taxi:to:c-tvr' }],
      channel: 'WEB',
      botName: null,
      operatorEmail: null,
      edited: true,
      createdAt: '2026-01-01T00:03:00Z',
    });
    tick();
    fixture.detectChanges();

    expect(chatService.messages().length).toBe(2);
    const edited = chatService.messages()[1];
    expect(edited.content).toBe('Step 2/6: Куда едем?');
    expect(edited.buttons?.map((b) => b.callbackData)).toEqual([
      'taxi:to:c-tvr',
    ]);
  }));

  it('should drop an edit event for a message the client does not have yet', fakeAsync(() => {
    const streamSubject = new Subject<ChatStreamEvent>();
    jest
      .spyOn(chatService, 'connectStream')
      .mockReturnValue(streamSubject.asObservable());

    fixture.detectChanges();
    httpMock.expectOne('/api/v1/chat/messages').flush(mockMessages);
    tick();
    fixture.detectChanges();
    expect(chatService.messages().length).toBe(2);

    // No duplicate bubble: the next history reload delivers the final state.
    streamSubject.next({
      messageId: 'unknown-edit',
      conversationId: 'conv1',
      senderRole: 'BOT',
      content: 'Orphan edit',
      channel: 'WEB',
      botName: null,
      operatorEmail: null,
      edited: true,
      createdAt: '2026-01-01T00:03:00Z',
    });
    tick();
    fixture.detectChanges();

    expect(chatService.messages().length).toBe(2);
    expect(
      chatService.messages().some((m) => m.content === 'Orphan edit'),
    ).toBe(false);
  }));

  describe('delivery failure visibility (design D13)', () => {
    const failureNotice =
      'Не удалось доставить сообщение. Мы уже занимаемся этим.';

    it('renders the friendly delivery notice from history under the failed message', fakeAsync(() => {
      jest.spyOn(chatService, 'connectStream').mockReturnValue(of());

      const failedReply: ChatMessage = {
        ...mockMessages[1],
        content: '',
        buttons: [{ title: 'Да', callbackData: 'yes' }],
        deliveredTo: ['WEB'],
        deliveryNotice: failureNotice,
      };

      fixture.detectChanges();
      httpMock.expectOne('/api/v1/chat/messages').flush([failedReply]);
      tick();
      fixture.detectChanges();

      const compiled = fixture.nativeElement as HTMLElement;
      const notice = compiled.querySelector('.delivery-notice');
      expect(notice?.textContent?.trim()).toBe(failureNotice);
      // Exactly one row: the notice is part of the bubble, not a new one.
      expect(compiled.querySelectorAll('.message').length).toBe(1);
    }));

    it('attaches a DELIVERY_ERROR SSE notice to the existing bubble without adding a duplicate', fakeAsync(() => {
      const streamSubject = new Subject<ChatStreamEvent>();
      jest
        .spyOn(chatService, 'connectStream')
        .mockReturnValue(streamSubject.asObservable());

      fixture.detectChanges();
      httpMock.expectOne('/api/v1/chat/messages').flush(mockMessages);
      tick();
      fixture.detectChanges();
      expect(chatService.messages().length).toBe(2);

      // The failure event describes an already-known row: the notice is
      // attached to it, no new bubble is appended.
      streamSubject.next({
        messageId: '2',
        conversationId: 'conv1',
        senderRole: 'BOT',
        content: 'Hi there!',
        channel: null,
        botName: null,
        operatorEmail: null,
        deliveryNotice: failureNotice,
        createdAt: '2026-01-01T00:04:00Z',
      });
      tick();
      fixture.detectChanges();

      expect(chatService.messages().length).toBe(2);
      expect(chatService.messages()[1].deliveryNotice).toBe(failureNotice);
      const compiled = fixture.nativeElement as HTMLElement;
      expect(
        compiled
          .querySelectorAll('.message')[1]
          .querySelector('.delivery-notice'),
      ).toBeTruthy();
    }));

    it('drops a DELIVERY_ERROR event for a message the client does not have yet', fakeAsync(() => {
      const streamSubject = new Subject<ChatStreamEvent>();
      jest
        .spyOn(chatService, 'connectStream')
        .mockReturnValue(streamSubject.asObservable());

      fixture.detectChanges();
      httpMock.expectOne('/api/v1/chat/messages').flush(mockMessages);
      tick();
      fixture.detectChanges();

      // Unknown id: ignored live — the next history reload delivers the
      // flagged row, so the user still sees the notice.
      streamSubject.next({
        messageId: 'unknown-failure',
        conversationId: 'conv1',
        senderRole: 'BOT',
        content: '',
        channel: null,
        botName: null,
        operatorEmail: null,
        deliveryNotice: failureNotice,
        createdAt: '2026-01-01T00:04:00Z',
      });
      tick();
      fixture.detectChanges();

      expect(chatService.messages().length).toBe(2);
      expect(
        chatService.messages().some((m) => m.id === 'unknown-failure'),
      ).toBe(false);
    }));
  });

  it('should reload history after the SSE stream reconnects', fakeAsync(() => {
    const streamSubject = new Subject<ChatStreamEvent>();
    jest
      .spyOn(chatService, 'connectStream')
      .mockReturnValue(streamSubject.asObservable());

    fixture.detectChanges();
    httpMock.expectOne('/api/v1/chat/messages').flush(mockMessages);
    tick();
    fixture.detectChanges();
    expect(chatService.messages().length).toBe(2);

    // The stream dropped and successfully reopened (e.g. backend restart);
    // a reply delivered during the gap must appear via the history reload.
    const recoveredMsg: ChatMessage = {
      id: 'recovered-1',
      conversationId: 'conv1',
      senderRole: 'BOT',
      content: 'Recovered reply',
      buttons: null,
      channel: 'WEB',
      botName: null,
      operatorEmail: null,
      replyTo: null,
      deliveredTo: ['WEB'],
      deliveryNotice: null,
      readAt: null,
      createdAt: '2026-01-01T00:05:00Z',
    };
    chatService.reconnected.set(1);
    tick();
    // Signal-driven effects are flushed by change detection
    fixture.detectChanges();

    const reloadReq = httpMock.expectOne('/api/v1/chat/messages');
    expect(reloadReq.request.method).toBe('GET');
    reloadReq.flush([...mockMessages, recoveredMsg]);
    tick();
    fixture.detectChanges();

    expect(chatService.messages().length).toBe(3);
    expect(chatService.messages()[2].content).toBe('Recovered reply');
  }));

  it('should format time correctly', () => {
    const formatted = component.formatTime('2026-01-01T12:30:45Z');
    expect(formatted).toBeTruthy();
    // The exact format depends on locale, but it should contain digits
    expect(formatted).toMatch(/\d/);
  });

  it('should handle formatTime with invalid date', () => {
    const formatted = component.formatTime('invalid');
    expect(formatted).toBe('');
  });

  describe('inline keyboard buttons', () => {
    const botWithButtons: ChatMessage = {
      id: 'bot-kb',
      conversationId: 'conv1',
      senderRole: 'BOT',
      content: 'Choose',
      buttons: [
        { title: 'Yes', callbackData: 'yes' },
        { title: 'No', callbackData: 'no' },
      ],
      channel: 'WEB',
      botName: null,
      operatorEmail: null,
      replyTo: null,
      deliveredTo: ['WEB'],
      deliveryNotice: null,
      readAt: null,
      createdAt: '2026-01-01T00:10:00Z',
    };

    it('renders a keyboard under a BOT message that carries buttons', fakeAsync(() => {
      jest.spyOn(chatService, 'connectStream').mockReturnValue(of());
      fixture.detectChanges();
      httpMock.expectOne('/api/v1/chat/messages').flush([botWithButtons]);
      tick();
      fixture.detectChanges();

      const compiled = fixture.nativeElement as HTMLElement;
      const buttons =
        compiled.querySelectorAll<HTMLButtonElement>('.keyboard-button');
      expect(buttons.length).toBe(2);
      expect(buttons[0].textContent?.trim()).toBe('Yes');
      expect(buttons[1].textContent?.trim()).toBe('No');
    }));

    it('does not render a keyboard for a BOT message without buttons', fakeAsync(() => {
      jest.spyOn(chatService, 'connectStream').mockReturnValue(of());
      fixture.detectChanges();
      httpMock
        .expectOne('/api/v1/chat/messages')
        .flush([{ ...botWithButtons, buttons: null }]);
      tick();
      fixture.detectChanges();

      const compiled = fixture.nativeElement as HTMLElement;
      expect(compiled.querySelector('.keyboard')).toBeNull();
    }));

    it('clicking a button posts to /chat/button-callbacks and does not append the click', fakeAsync(() => {
      jest.spyOn(chatService, 'connectStream').mockReturnValue(of());
      fixture.detectChanges();
      httpMock.expectOne('/api/v1/chat/messages').flush([botWithButtons]);
      tick();
      fixture.detectChanges();

      // Pre-check: only one message in the store.
      expect(chatService.messages().length).toBe(1);

      const compiled = fixture.nativeElement as HTMLElement;
      const yesBtn =
        compiled.querySelector<HTMLButtonElement>('.keyboard-button')!;
      yesBtn.click();
      fixture.detectChanges();

      const req = httpMock.expectOne('/api/v1/chat/button-callbacks');
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ callbackData: 'yes' });

      // Server returns a USER/BUTTON-kind message; the frontend must NOT
      // append it to the visible list — that would be the echo the specs
      // forbid. The store still has only the original BOT message.
      req.flush(
        {
          id: 'click-1',
          conversationId: 'conv1',
          senderRole: 'USER',
          content: 'yes',
          buttons: null,
          channel: 'WEB',
          botName: null,
          operatorEmail: null,
          replyTo: null,
          deliveredTo: ['WEB'],
          deliveryNotice: null,
          readAt: null,
          createdAt: '2026-01-01T00:11:00Z',
        } satisfies ChatMessage,
        { status: 201, statusText: 'Created' },
      );
      tick();
      fixture.detectChanges();

      expect(chatService.messages().length).toBe(1);
      expect(chatService.messages()[0].id).toBe(botWithButtons.id);
    }));

    it('SSE event carrying buttons propagates them into the message store', fakeAsync(() => {
      const streamSubject = new Subject<ChatStreamEvent>();
      jest
        .spyOn(chatService, 'connectStream')
        .mockReturnValue(streamSubject.asObservable());

      fixture.detectChanges();
      httpMock.expectOne('/api/v1/chat/messages').flush([]);
      tick();
      fixture.detectChanges();

      streamSubject.next({
        messageId: 'evt-kb',
        conversationId: 'conv1',
        senderRole: 'BOT',
        content: 'Pick one',
        buttons: [{ title: 'Ping', callbackData: 'ping' }],
        channel: 'WEB',
        botName: null,
        operatorEmail: null,
        createdAt: '2026-01-01T00:12:00Z',
      });
      tick();
      fixture.detectChanges();

      const messages = chatService.messages();
      expect(messages.length).toBe(1);
      expect(messages[0].buttons).toEqual([
        { title: 'Ping', callbackData: 'ping' },
      ]);

      const compiled = fixture.nativeElement as HTMLElement;
      const btn = compiled.querySelector<HTMLButtonElement>('.keyboard-button');
      expect(btn?.textContent?.trim()).toBe('Ping');
    }));
  });

  describe('channel badges and identity coloring', () => {
    /** Flushes history into a fresh fixture and returns the rendered root. */
    const render = (messages: ChatMessage[]): HTMLElement => {
      jest.spyOn(chatService, 'connectStream').mockReturnValue(of());
      fixture.detectChanges();
      httpMock.expectOne('/api/v1/chat/messages').flush(messages);
      tick();
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };

    const identityClasses = (element: Element): string[] =>
      Array.from(element.classList).filter((name) =>
        name.startsWith('msg-identity-'),
      );

    const telegramUser: ChatMessage = {
      id: 'tg-user',
      conversationId: 'conv1',
      senderRole: 'USER',
      content: 'From Telegram',
      buttons: null,
      channel: 'TELEGRAM',
      botName: 'Support Bot',
      operatorEmail: null,
      replyTo: null,
      deliveredTo: ['TELEGRAM'],
      deliveryNotice: null,
      readAt: null,
      createdAt: '2026-01-01T00:20:00Z',
    };

    const telegramReply: ChatMessage = {
      id: 'tg-reply',
      conversationId: 'conv1',
      senderRole: 'BOT',
      content: 'Delivered reply',
      buttons: null,
      channel: 'TELEGRAM',
      botName: 'Support Bot',
      operatorEmail: null,
      replyTo: null,
      deliveredTo: ['WEB', 'TELEGRAM'],
      deliveryNotice: null,
      readAt: null,
      createdAt: '2026-01-01T00:21:00Z',
    };

    it('shows send and delivery badges for telegram traffic', fakeAsync(() => {
      const compiled = render([telegramUser, telegramReply]);
      const badges = compiled.querySelectorAll('.channel-badge');

      expect(badges.length).toBe(2);
      expect(badges[0].textContent?.trim()).toBe(
        'отправлено из Telegram · Support Bot',
      );
      expect(badges[1].textContent?.trim()).toBe('доставлено в Telegram');
    }));

    it('shows the send badge for web messages and none for web-only replies', fakeAsync(() => {
      const compiled = render(mockMessages);
      const badges = compiled.querySelectorAll('.channel-badge');

      expect(badges.length).toBe(1);
      expect(badges[0].textContent?.trim()).toBe('отправлено из веб-чата');
    }));

    it('signs a console reply with the operator email', fakeAsync(() => {
      const operatorReply: ChatMessage = {
        ...telegramReply,
        id: 'op-reply',
        channel: 'WEB',
        botName: null,
        operatorEmail: 'admin@kaufman.bot',
        deliveredTo: ['WEB'],
      };
      const compiled = render([operatorReply]);

      expect(
        compiled.querySelector('.message .sender')?.textContent?.trim(),
      ).toBe('admin@kaufman.bot');
      expect(compiled.querySelector('.channel-badge')).toBeNull();
    }));

    it('colors replies delivered through different bots differently', fakeAsync(() => {
      const otherBotReply: ChatMessage = {
        ...telegramReply,
        id: 'tg-reply-2',
        botName: 'Sales Bot',
      };
      const compiled = render([telegramReply, otherBotReply]);
      const [first, second] = Array.from(compiled.querySelectorAll('.message'));

      const firstClass = identityClasses(first);
      const secondClass = identityClasses(second);
      expect(firstClass.length).toBe(1);
      expect(secondClass.length).toBe(1);
      // A different bot always gets a different palette slot, so the two
      // replies stay distinguishable by background, not only by badge text.
      expect(firstClass[0]).not.toBe(secondClass[0]);
    }));

    it('keeps the same color for the same bot across messages', fakeAsync(() => {
      const compiled = render([telegramUser, telegramReply]);
      const [first, second] = Array.from(compiled.querySelectorAll('.message'));

      expect(identityClasses(first)).toEqual(identityClasses(second));
    }));

    it('renders a legacy message without a badge', fakeAsync(() => {
      const legacy: ChatMessage = {
        ...mockMessages[0],
        id: 'legacy-1',
        content: 'Old message',
        channel: null,
        botName: null,
        operatorEmail: null,
      };
      const compiled = render([legacy]);

      expect(compiled.querySelector('.channel-badge')).toBeNull();
      expect(
        compiled.querySelector('.message')?.classList.contains('user'),
      ).toBe(true);
      expect(compiled.querySelector('.sender')?.textContent?.trim()).toBe('Вы');
    }));

    it('renders the badge for an SSE event carrying the channel snapshot', fakeAsync(() => {
      const streamSubject = new Subject<ChatStreamEvent>();
      jest
        .spyOn(chatService, 'connectStream')
        .mockReturnValue(streamSubject.asObservable());

      fixture.detectChanges();
      httpMock.expectOne('/api/v1/chat/messages').flush([]);
      tick();
      fixture.detectChanges();

      streamSubject.next({
        messageId: 'evt-tg',
        conversationId: 'conv1',
        senderRole: 'BOT',
        content: 'Via SSE',
        channel: 'TELEGRAM',
        botName: 'Support Bot',
        operatorEmail: null,
        createdAt: '2026-01-01T00:22:00Z',
      });
      tick();
      fixture.detectChanges();

      expect(
        fixture.nativeElement
          .querySelector('.channel-badge')
          ?.textContent?.trim(),
      ).toBe('доставлено в Telegram · Support Bot');
    }));
  });

  describe('quoted replies', () => {
    /** Flushes history into a fresh fixture and returns the rendered root. */
    const render = (messages: ChatMessage[]): HTMLElement => {
      jest.spyOn(chatService, 'connectStream').mockReturnValue(of());
      fixture.detectChanges();
      httpMock.expectOne('/api/v1/chat/messages').flush(messages);
      tick();
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };

    const userQuestion: ChatMessage = {
      id: 'q-1',
      conversationId: 'conv1',
      senderRole: 'USER',
      content: 'Question about the order',
      buttons: null,
      channel: 'WEB',
      botName: null,
      operatorEmail: null,
      replyTo: null,
      deliveredTo: ['WEB'],
      deliveryNotice: null,
      readAt: null,
      createdAt: '2026-01-01T00:30:00Z',
    };

    const quotedReply: ChatMessage = {
      id: 'q-2',
      conversationId: 'conv1',
      senderRole: 'BOT',
      content: 'The order is confirmed',
      buttons: null,
      channel: 'TELEGRAM',
      botName: null,
      operatorEmail: 'admin@kaufman.bot',
      replyTo: {
        id: 'q-1',
        senderRole: 'USER',
        content: 'Question about the order',
      },
      deliveredTo: ['WEB', 'TELEGRAM'],
      deliveryNotice: null,
      readAt: null,
      createdAt: '2026-01-01T00:31:00Z',
    };

    it('renders the quote block and the telegram badge for a dual-delivery reply', fakeAsync(() => {
      const compiled = render([userQuestion, quotedReply]);

      const quote = compiled.querySelector('.quote');
      expect(quote).toBeTruthy();
      expect(quote?.querySelector('.quote-sender')?.textContent?.trim()).toBe(
        'Пользователь',
      );
      expect(quote?.querySelector('.quote-content')?.textContent?.trim()).toBe(
        'Question about the order',
      );

      const messages = compiled.querySelectorAll('.message');
      expect(
        messages[1].querySelector('.channel-badge')?.textContent?.trim(),
      ).toBe('доставлено в Telegram');
    }));

    it('renders no quote and no delivery badge for a plain web-only reply', fakeAsync(() => {
      const plainReply: ChatMessage = {
        ...quotedReply,
        id: 'q-3',
        content: 'Plain answer',
        channel: 'WEB',
        replyTo: null,
        deliveredTo: ['WEB'],
      };
      const compiled = render([userQuestion, plainReply]);

      expect(compiled.querySelector('.quote')).toBeNull();
      const messages = compiled.querySelectorAll('.message');
      expect(messages[1].querySelector('.channel-badge')).toBeNull();
    }));

    it('renders the quote and the badge for an SSE event carrying them', fakeAsync(() => {
      const streamSubject = new Subject<ChatStreamEvent>();
      jest
        .spyOn(chatService, 'connectStream')
        .mockReturnValue(streamSubject.asObservable());

      fixture.detectChanges();
      httpMock.expectOne('/api/v1/chat/messages').flush([]);
      tick();
      fixture.detectChanges();

      streamSubject.next({
        messageId: 'evt-quote',
        conversationId: 'conv1',
        senderRole: 'BOT',
        content: 'Answer via SSE',
        channel: 'TELEGRAM',
        botName: null,
        operatorEmail: 'admin@kaufman.bot',
        replyTo: {
          id: 'q-1',
          senderRole: 'USER',
          content: 'Question about the order',
        },
        deliveredTo: ['WEB', 'TELEGRAM'],
        createdAt: '2026-01-01T00:32:00Z',
      });
      tick();
      fixture.detectChanges();

      const compiled = fixture.nativeElement as HTMLElement;
      expect(compiled.querySelector('.quote')?.textContent).toContain(
        'Question about the order',
      );
      expect(
        compiled.querySelector('.channel-badge')?.textContent?.trim(),
      ).toBe('доставлено в Telegram');
    }));
  });

  describe('views sidebar', () => {
    const dialogMessage = (overrides: Partial<ChatMessage>): ChatMessage => ({
      id: 'x',
      conversationId: 'conv1',
      senderRole: 'USER',
      content: 'text',
      buttons: null,
      channel: null,
      botName: null,
      operatorEmail: null,
      replyTo: null,
      deliveredTo: [],
      deliveryNotice: null,
      readAt: null,
      createdAt: '2026-01-01T00:00:00Z',
      ...overrides,
    });

    const botDialog: ChatMessage[] = [
      dialogMessage({
        id: 'w-1',
        content: 'Web question',
        channel: 'WEB',
        deliveredTo: ['WEB'],
      }),
      dialogMessage({
        id: 't-1',
        content: 'Telegram question',
        channel: 'TELEGRAM',
        botName: 'Support Bot',
        deliveredTo: ['TELEGRAM'],
        createdAt: '2026-01-01T00:01:00Z',
      }),
      dialogMessage({
        id: 't-2',
        senderRole: 'BOT',
        content: 'Telegram reply',
        channel: 'TELEGRAM',
        botName: 'Support Bot',
        deliveredTo: ['WEB', 'TELEGRAM'],
        createdAt: '2026-01-01T00:02:00Z',
      }),
    ];

    const profileOf = (telegramBotName: string | null): AuthProfile => ({
      user: {
        id: 'u-1',
        email: 'user@example.com',
        role: 'USER',
        isActive: true,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        telegramBotId: telegramBotName ? 'bot-1' : null,
        telegramBotName,
      },
      apiKey: {
        id: 'k-1',
        name: 'default',
        key: 'masked-key',
        isActive: true,
        expiresAt: null,
      },
    });

    const renderHistory = (messages: ChatMessage[]): void => {
      fixture.detectChanges();
      httpMock.expectOne('/api/v1/chat/messages').flush(messages);
    };

    /** Logs the session in with the given assigned bot (sync flush). */
    const loginAs = (telegramBotName: string | null): void => {
      session.login('key-1').subscribe();
      const req = httpMock.expectOne('/api/v1/auth/login');
      req.flush(profileOf(telegramBotName));
    };

    const viewItems = (): HTMLButtonElement[] =>
      Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll('.view-item'),
      ) as HTMLButtonElement[];

    const messageCount = (): number =>
      (fixture.nativeElement as HTMLElement).querySelectorAll('.message')
        .length;

    it('lists the whole dialog, the mock bot and every Telegram bot seen', () => {
      renderHistory(botDialog);
      loginAs('Sales Bot');
      fixture.detectChanges();

      const items = viewItems();
      expect(items.length).toBe(4);
      expect(component.viewItems().map((item) => item.id)).toEqual([
        'all',
        'web',
        'telegram:Support Bot',
        'telegram:Sales Bot',
      ]);
      expect(items[0].classList.contains('active')).toBe(true);
      expect(items[1].textContent?.trim()).toBe('Мок-сервер бот');
    });

    it('shows only the selected bot conversation after choosing its item', () => {
      renderHistory(botDialog);
      fixture.detectChanges();

      const items = viewItems();
      items[2].click();
      fixture.detectChanges();

      let messages = (fixture.nativeElement as HTMLElement).querySelectorAll(
        '.message',
      );
      expect(messages.length).toBe(2);
      expect(messages[0].textContent).toContain('Telegram question');

      items[1].click();
      fixture.detectChanges();
      messages = (fixture.nativeElement as HTMLElement).querySelectorAll(
        '.message',
      );
      expect(messages.length).toBe(1);
      expect(messages[0].textContent).toContain('Web question');
    });

    it('highlights the active sidebar item after switching views', () => {
      renderHistory(botDialog);
      fixture.detectChanges();

      const items = viewItems();
      expect(items[0].classList.contains('active')).toBe(true);

      items[1].click();
      fixture.detectChanges();
      expect(items[0].classList.contains('active')).toBe(false);
      expect(items[1].classList.contains('active')).toBe(true);
    });

    it('disables sending in a Telegram view and shows the hint', fakeAsync(() => {
      renderHistory(botDialog);
      fixture.detectChanges();

      viewItems()[2].click();
      fixture.detectChanges();
      expect(component.isTelegramViewSelected()).toBe(true);
      // NgModel applies the [disabled] binding through control.disable() on a
      // microtask — tick() lets it reach the native input before the asserts.
      tick();

      const compiled = fixture.nativeElement as HTMLElement;
      const input =
        compiled.querySelector<HTMLInputElement>('.input-form input');
      const submit = compiled.querySelector<HTMLButtonElement>(
        '.input-form button[type="submit"]',
      );
      expect(input?.disabled).toBe(true);
      expect(submit?.disabled).toBe(true);
      expect(compiled.querySelector('.input-hint')).toBeTruthy();

      component.inputText = 'From web UI';
      component.onSend();
      httpMock.expectNone('/api/v1/chat/messages');
    }));

    it('keeps sending enabled in the whole-dialog and mock-bot views', () => {
      renderHistory(botDialog);
      fixture.detectChanges();

      const compiled = fixture.nativeElement as HTMLElement;
      const input =
        compiled.querySelector<HTMLInputElement>('.input-form input');
      const submit = compiled.querySelector<HTMLButtonElement>(
        '.input-form button[type="submit"]',
      );
      component.inputText = 'Mock bot message';
      fixture.detectChanges();
      expect(input?.disabled).toBe(false);
      expect(submit?.disabled).toBe(false);
      expect(compiled.querySelector('.input-hint')).toBeNull();

      viewItems()[1].click();
      fixture.detectChanges();
      expect(input?.disabled).toBe(false);
      expect(component.isTelegramViewSelected()).toBe(false);

      component.onSend();
      const sendReq = httpMock.expectOne('/api/v1/chat/messages');
      expect(sendReq.request.method).toBe('POST');
      const sent = dialogMessage({
        id: 'w-2',
        content: 'Mock bot message',
        channel: 'WEB',
        deliveredTo: ['WEB'],
      });
      sendReq.flush(sent, { status: 201, statusText: 'Created' });
    });

    it('appends the profile assigned bot even without a conversation', () => {
      renderHistory([]);
      loginAs('Assigned Bot');
      fixture.detectChanges();

      expect(component.viewItems().map((item) => item.id)).toEqual([
        'all',
        'web',
        'telegram:Assigned Bot',
      ]);
      expect(viewItems().length).toBe(3);
    });

    it('does not duplicate the assigned bot already present in history', () => {
      renderHistory(botDialog);
      loginAs('Support Bot');
      fixture.detectChanges();

      expect(component.viewItems().map((item) => item.id)).toEqual([
        'all',
        'web',
        'telegram:Support Bot',
      ]);
    });

    it('shows the empty state of the selected view with no messages in it', () => {
      renderHistory(botDialog);
      fixture.detectChanges();

      viewItems()[2].click();
      fixture.detectChanges();
      // The Support Bot view has messages — no empty state there.
      expect(
        (fixture.nativeElement as HTMLElement).querySelector('.empty'),
      ).toBeNull();

      component.selectView('telegram:Other Bot');
      fixture.detectChanges();
      const empty = (fixture.nativeElement as HTMLElement).querySelector(
        '.empty',
      );
      expect(empty?.textContent).toContain('пока нет сообщений');
    });
  });

  describe('views live updates', () => {
    const dialogMessage = (overrides: Partial<ChatMessage>): ChatMessage => ({
      id: 'x',
      conversationId: 'conv1',
      senderRole: 'USER',
      content: 'text',
      buttons: null,
      channel: null,
      botName: null,
      operatorEmail: null,
      replyTo: null,
      deliveredTo: [],
      deliveryNotice: null,
      readAt: null,
      createdAt: '2026-01-01T00:00:00Z',
      ...overrides,
    });

    const botDialog: ChatMessage[] = [
      dialogMessage({
        id: 'w-1',
        content: 'Web question',
        channel: 'WEB',
        deliveredTo: ['WEB'],
      }),
      dialogMessage({
        id: 't-1',
        content: 'Telegram question',
        channel: 'TELEGRAM',
        botName: 'Support Bot',
        deliveredTo: ['TELEGRAM'],
        createdAt: '2026-01-01T00:01:00Z',
      }),
      dialogMessage({
        id: 't-2',
        senderRole: 'BOT',
        content: 'Telegram reply',
        channel: 'TELEGRAM',
        botName: 'Support Bot',
        deliveredTo: ['WEB', 'TELEGRAM'],
        createdAt: '2026-01-01T00:02:00Z',
      }),
    ];

    const sseEvent = (
      overrides: Partial<ChatStreamEvent> = {},
    ): ChatStreamEvent => ({
      messageId: 'sse-1',
      conversationId: 'conv1',
      senderRole: 'BOT',
      content: 'Live reply',
      channel: 'TELEGRAM',
      botName: 'Support Bot',
      operatorEmail: null,
      createdAt: '2026-01-01T00:09:00Z',
      ...overrides,
    });

    /** Renders with the given history and a controllable SSE stream. */
    const renderWithStream = (
      messages: ChatMessage[],
    ): Subject<ChatStreamEvent> => {
      const streamSubject = new Subject<ChatStreamEvent>();
      jest
        .spyOn(chatService, 'connectStream')
        .mockReturnValue(streamSubject.asObservable());
      fixture.detectChanges();
      httpMock.expectOne('/api/v1/chat/messages').flush(messages);
      tick();
      fixture.detectChanges();
      return streamSubject;
    };

    const viewItems = (): HTMLButtonElement[] =>
      Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll('.view-item'),
      ) as HTMLButtonElement[];

    const messageCount = (): number =>
      (fixture.nativeElement as HTMLElement).querySelectorAll('.message')
        .length;

    it('appends a live reply to the currently open bot view', fakeAsync(() => {
      const stream = renderWithStream(botDialog);
      viewItems()[2].click();
      fixture.detectChanges();
      expect(messageCount()).toBe(2);

      stream.next(sseEvent());
      tick();
      fixture.detectChanges();

      expect(chatService.messages().length).toBe(4);
      expect(messageCount()).toBe(3);
      const compiled = fixture.nativeElement as HTMLElement;
      expect(
        compiled.querySelectorAll('.message')[2].querySelector('.content')
          ?.textContent,
      ).toContain('Live reply');
    }));

    it('hides a live reply from another bot until its view is selected', fakeAsync(() => {
      const stream = renderWithStream(botDialog);
      viewItems()[2].click();
      fixture.detectChanges();

      stream.next(
        sseEvent({ botName: 'Sales Bot', content: 'Sales live reply' }),
      );
      tick();
      fixture.detectChanges();

      // The message arrived but stays out of the open Support Bot view.
      expect(chatService.messages().length).toBe(4);
      expect(messageCount()).toBe(2);

      component.selectView('telegram:Sales Bot');
      fixture.detectChanges();
      expect(messageCount()).toBe(1);
    }));

    it('rewrites an edited bubble in place inside the open view', fakeAsync(() => {
      const stream = renderWithStream(botDialog);
      viewItems()[2].click();
      fixture.detectChanges();

      stream.next(
        sseEvent({
          messageId: 't-2',
          edited: true,
          content: 'Rewritten reply',
          buttons: [{ title: 'Ок', callbackData: 'ok:1' }],
        }),
      );
      tick();
      fixture.detectChanges();

      expect(chatService.messages().length).toBe(3);
      expect(messageCount()).toBe(2);
      const compiled = fixture.nativeElement as HTMLElement;
      const messages = compiled.querySelectorAll('.message');
      expect(messages[1].querySelector('.content')?.textContent).toContain(
        'Rewritten reply',
      );
    }));

    it('keeps the whole-dialog view live across channels', fakeAsync(() => {
      const stream = renderWithStream(botDialog);
      expect(messageCount()).toBe(3);

      stream.next(sseEvent({ content: 'Telegram live reply' }));
      tick();
      stream.next(
        sseEvent({
          messageId: 'sse-2',
          channel: 'WEB',
          botName: null,
          content: 'Web live reply',
        }),
      );
      tick();
      fixture.detectChanges();

      expect(chatService.messages().length).toBe(5);
      expect(messageCount()).toBe(5);
    }));
  });
});
