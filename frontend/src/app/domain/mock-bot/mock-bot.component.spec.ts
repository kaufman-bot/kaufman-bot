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
import { of, Subject } from 'rxjs';
import { MockBotComponent } from './mock-bot.component';
import {
  ConversationMessage,
  ConversationSummary,
  MockBotService,
  MockBotStreamEvent,
} from './mock-bot.service';

describe('MockBotComponent', () => {
  let component: MockBotComponent;
  let fixture: ComponentFixture<MockBotComponent>;
  let mockBotService: MockBotService;
  let httpMock: HttpTestingController;

  const mockConversations: ConversationSummary[] = [
    {
      id: 'conv1',
      userId: 'user1',
      userEmail: 'user1@test.com',
      lastMessage: 'Hello bot',
      lastMessageSenderRole: 'USER',
      lastMessageChannel: 'WEB',
      lastMessageAt: '2026-01-01T00:00:00Z',
      unreadCount: 2,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:05:00Z',
    },
    {
      id: 'conv2',
      userId: 'user2',
      userEmail: 'user2@test.com',
      lastMessage: 'Bot reply',
      lastMessageSenderRole: 'BOT',
      lastMessageChannel: 'TELEGRAM',
      lastMessageAt: '2026-01-01T00:10:00Z',
      unreadCount: 0,
      createdAt: '2026-01-01T00:08:00Z',
      updatedAt: '2026-01-01T00:10:00Z',
    },
  ];

  const mockMessages: ConversationMessage[] = [
    {
      id: 'msg1',
      conversationId: 'conv1',
      senderRole: 'USER',
      content: 'Hello',
      buttons: null,
      channel: 'WEB',
      botName: null,
      operatorEmail: null,
      replyTo: null,
      deliveredTo: ['WEB'],
      deliveryErrors: [],
      readAt: null,
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'msg2',
      conversationId: 'conv1',
      senderRole: 'BOT',
      content: 'Hi there!',
      buttons: null,
      channel: 'WEB',
      botName: null,
      operatorEmail: null,
      replyTo: null,
      deliveredTo: ['WEB'],
      deliveryErrors: [],
      readAt: '2026-01-01T00:01:00Z',
      createdAt: '2026-01-01T00:01:00Z',
    },
  ];

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MockBotComponent],
      providers: [
        MockBotService,
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });

    fixture = TestBed.createComponent(MockBotComponent);
    component = fixture.componentInstance;
    mockBotService = TestBed.inject(MockBotService);
    httpMock = TestBed.inject(HttpTestingController);

    // Every test triggers ngOnInit which lists presets; default to an
    // empty list so the panel starts clean. Individual tests override
    // this spy when they need a preset in the response.
    jest.spyOn(mockBotService, 'listPresets').mockReturnValue(of([]));
  });

  afterEach(() => {
    try {
      const reqs = httpMock.match(() => true);
      reqs.forEach((r) => r.flush([]));
    } catch {
      // No pending requests
    }
    httpMock.verify();
    mockBotService.disconnectStream();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should load conversations on init', fakeAsync(() => {
    // Spy on connectStream to prevent actual SSE connection
    jest
      .spyOn(mockBotService, 'connectStream')
      .mockReturnValue(new Subject<MockBotStreamEvent>().asObservable());

    fixture.detectChanges();

    // Flush conversations list
    const convReq = httpMock.expectOne('/api/v1/mock-bot/conversations');
    convReq.flush(mockConversations);
    tick();

    expect(mockBotService.conversations().length).toBe(2);
  }));

  it('should render conversation list', fakeAsync(() => {
    jest
      .spyOn(mockBotService, 'connectStream')
      .mockReturnValue(new Subject<MockBotStreamEvent>().asObservable());

    fixture.detectChanges();
    httpMock
      .expectOne('/api/v1/mock-bot/conversations')
      .flush(mockConversations);
    tick();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const items = compiled.querySelectorAll('.conversation-item');
    expect(items.length).toBe(2);

    // First conversation shows unread badge
    expect(items[0].querySelector('.unread-badge')?.textContent).toContain('2');
    expect(items[0].querySelector('.conv-email')?.textContent).toContain(
      'user1@test.com',
    );
  }));

  it('should select conversation and load messages', fakeAsync(() => {
    jest
      .spyOn(mockBotService, 'connectStream')
      .mockReturnValue(new Subject<MockBotStreamEvent>().asObservable());

    fixture.detectChanges();
    httpMock
      .expectOne('/api/v1/mock-bot/conversations')
      .flush(mockConversations);
    tick();
    fixture.detectChanges();

    // Click on first conversation
    component.onSelectConversation('user1');

    // Should flush messages request
    const msgReq = httpMock.expectOne(
      '/api/v1/mock-bot/conversations/user1/messages',
    );
    msgReq.flush(mockMessages);
    tick();

    // Should also refresh conversations
    httpMock
      .expectOne('/api/v1/mock-bot/conversations')
      .flush(mockConversations);
    tick();

    expect(mockBotService.selectedUserId()).toBe('user1');
    expect(mockBotService.messages().length).toBe(2);
  }));

  it('should show "no selection" when no conversation is selected', fakeAsync(() => {
    jest
      .spyOn(mockBotService, 'connectStream')
      .mockReturnValue(new Subject<MockBotStreamEvent>().asObservable());

    fixture.detectChanges();
    httpMock
      .expectOne('/api/v1/mock-bot/conversations')
      .flush(mockConversations);
    tick();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.no-selection')).toBeTruthy();
  }));

  it('should send reply and clear input', fakeAsync(() => {
    jest
      .spyOn(mockBotService, 'connectStream')
      .mockReturnValue(new Subject<MockBotStreamEvent>().asObservable());

    fixture.detectChanges();
    httpMock
      .expectOne('/api/v1/mock-bot/conversations')
      .flush(mockConversations);
    tick();
    fixture.detectChanges();

    // Select a conversation first
    component.onSelectConversation('user1');
    httpMock
      .expectOne('/api/v1/mock-bot/conversations/user1/messages')
      .flush(mockMessages);
    tick();
    httpMock
      .expectOne('/api/v1/mock-bot/conversations')
      .flush(mockConversations);
    tick();
    fixture.detectChanges();

    // Send reply
    component.replyText = '  Bot response  ';
    component.onSendReply();

    const replyReq = httpMock.expectOne(
      '/api/v1/mock-bot/conversations/user1/messages',
    );
    expect(replyReq.request.method).toBe('POST');
    expect(replyReq.request.body).toEqual({ content: 'Bot response' });

    const replyMsg: ConversationMessage = {
      id: 'msg3',
      conversationId: 'conv1',
      senderRole: 'BOT',
      content: 'Bot response',
      buttons: null,
      channel: 'WEB',
      botName: null,
      operatorEmail: 'admin@kaufman.bot',
      replyTo: null,
      deliveredTo: ['WEB'],
      deliveryErrors: [],
      readAt: null,
      createdAt: '2026-01-01T00:05:00Z',
    };
    replyReq.flush(replyMsg, { status: 201, statusText: 'Created' });
    tick();

    // Should refresh conversations
    httpMock
      .expectOne('/api/v1/mock-bot/conversations')
      .flush(mockConversations);
    tick();

    expect(component.replyText).toBe('');
    expect(component.sending()).toBe(false);
  }));

  it('should not send empty reply', fakeAsync(() => {
    jest
      .spyOn(mockBotService, 'connectStream')
      .mockReturnValue(new Subject<MockBotStreamEvent>().asObservable());

    fixture.detectChanges();
    httpMock
      .expectOne('/api/v1/mock-bot/conversations')
      .flush(mockConversations);
    tick();

    // Select conversation
    mockBotService.selectedUserId.set('user1');

    component.replyText = '   ';
    component.onSendReply();

    // No POST request should be made
    httpMock.expectNone('/api/v1/mock-bot/conversations/user1/messages');
  }));

  it('should get current user email', fakeAsync(() => {
    jest
      .spyOn(mockBotService, 'connectStream')
      .mockReturnValue(new Subject<MockBotStreamEvent>().asObservable());

    fixture.detectChanges();
    httpMock
      .expectOne('/api/v1/mock-bot/conversations')
      .flush(mockConversations);
    tick();

    mockBotService.selectedUserId.set('user1');
    expect(component.getCurrentUserEmail()).toBe('user1@test.com');

    mockBotService.selectedUserId.set('user2');
    expect(component.getCurrentUserEmail()).toBe('user2@test.com');

    mockBotService.selectedUserId.set('unknown');
    expect(component.getCurrentUserEmail()).toBe('unknown');
  }));

  it('should format time correctly', () => {
    const formatted = component.formatTime('2026-01-01T12:30:45Z');
    expect(formatted).toBeTruthy();
    expect(formatted).toMatch(/\d/);
  });

  it('should handle invalid date in formatTime', () => {
    const formatted = component.formatTime('invalid');
    expect(formatted).toBe('');
  });

  describe('button composer', () => {
    /** Boot the component and select the first conversation. */
    function openConversation(): void {
      jest
        .spyOn(mockBotService, 'connectStream')
        .mockReturnValue(new Subject<MockBotStreamEvent>().asObservable());
      fixture.detectChanges();
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      component.onSelectConversation('user1');
      httpMock
        .expectOne('/api/v1/mock-bot/conversations/user1/messages')
        .flush([]);
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      fixture.detectChanges();
    }

    it('add-button extends the working area with a blank slot', fakeAsync(() => {
      openConversation();

      component.onAddButton();
      component.onAddButton();

      expect(component.draftButtons().length).toBe(2);
      expect(component.draftButtons()[0]).toEqual({
        title: '',
        callbackData: '',
      });
    }));

    it('edit-button mutates only the targeted field', fakeAsync(() => {
      openConversation();
      component.onAddButton();

      component.onEditButton(0, 'title', 'Yes');
      component.onEditButton(0, 'callbackData', 'yes');

      expect(component.draftButtons()[0]).toEqual({
        title: 'Yes',
        callbackData: 'yes',
      });
    }));

    it('remove-button drops that slot', fakeAsync(() => {
      openConversation();
      component.onAddButton();
      component.onAddButton();
      component.onEditButton(1, 'title', 'X');

      component.onRemoveButton(0);

      expect(component.draftButtons().length).toBe(1);
      expect(component.draftButtons()[0].title).toBe('X');
    }));

    it('onSendReply attaches a trimmed working set to the POST body', fakeAsync(() => {
      openConversation();
      component.onAddButton();
      component.onEditButton(0, 'title', '  Yes  ');
      component.onEditButton(0, 'callbackData', '  yes  ');
      component.replyText = 'Choose';

      component.onSendReply();

      const replyReq = httpMock.expectOne(
        '/api/v1/mock-bot/conversations/user1/messages',
      );
      expect(replyReq.request.body).toEqual({
        content: 'Choose',
        buttons: [{ title: 'Yes', callbackData: 'yes' }],
      });

      replyReq.flush(
        {
          id: 'sent',
          conversationId: 'conv1',
          senderRole: 'BOT',
          content: 'Choose',
          buttons: [{ title: 'Yes', callbackData: 'yes' }],
          channel: 'WEB',
          botName: null,
          operatorEmail: 'admin@kaufman.bot',
          replyTo: null,
          deliveredTo: ['WEB'],
          deliveryErrors: [],
          readAt: null,
          createdAt: '2026-01-01T00:05:00Z',
        } satisfies ConversationMessage,
        { status: 201, statusText: 'Created' },
      );
      tick();

      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();

      // Composer is cleared after a successful send so the operator does
      // not accidentally resend the same keyboard.
      expect(component.draftButtons()).toEqual([]);
    }));

    it('onSendReply allows a buttons-only payload (empty content)', fakeAsync(() => {
      openConversation();
      component.onAddButton();
      component.onEditButton(0, 'title', 'Confirm');
      component.onEditButton(0, 'callbackData', 'confirm');
      component.replyText = '';

      expect(component.canReply()).toBe(true);
      component.onSendReply();

      const replyReq = httpMock.expectOne(
        '/api/v1/mock-bot/conversations/user1/messages',
      );
      expect(replyReq.request.body).toEqual({
        content: '',
        buttons: [{ title: 'Confirm', callbackData: 'confirm' }],
      });
      replyReq.flush({ id: 'x' }, { status: 201, statusText: 'Created' });
      tick();
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
    }));

    it('canReply is false when both text and buttons are blank', fakeAsync(() => {
      openConversation();
      component.replyText = '   ';
      expect(component.canReply()).toBe(false);

      component.onAddButton(); // blank slot
      expect(component.canReply()).toBe(false);
    }));
  });

  describe('preset panel', () => {
    const samplePreset = {
      id: 'p1',
      name: 'Yes/No',
      buttons: [
        { title: 'Yes', callbackData: 'yes' },
        { title: 'No', callbackData: 'no' },
      ],
      ownerId: 'admin-1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };

    function loadWithPreset(): void {
      jest
        .spyOn(mockBotService, 'connectStream')
        .mockReturnValue(new Subject<MockBotStreamEvent>().asObservable());
      jest
        .spyOn(mockBotService, 'listPresets')
        .mockReturnValue(of([samplePreset]));

      fixture.detectChanges();
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      fixture.detectChanges();
    }

    it('renders every caller-owned preset in the panel', fakeAsync(() => {
      loadWithPreset();

      const compiled = fixture.nativeElement as HTMLElement;
      const items = compiled.querySelectorAll('.preset-item');
      expect(items.length).toBe(1);
      const nameInput =
        items[0].querySelector<HTMLInputElement>('.preset-name');
      expect(nameInput?.value).toBe('Yes/No');
      const chips = items[0].querySelectorAll('.preset-chip');
      expect(chips.length).toBe(2);
      expect(chips[0].textContent?.trim()).toBe('Yes');
    }));

    it('onLoadPreset copies the preset buttons into the working area', fakeAsync(() => {
      loadWithPreset();
      expect(component.draftButtons().length).toBe(0);

      component.onLoadPreset(samplePreset);

      expect(component.draftButtons()).toEqual([
        { title: 'Yes', callbackData: 'yes' },
        { title: 'No', callbackData: 'no' },
      ]);
    }));

    it('onDeletePreset calls DELETE and removes it from the list', fakeAsync(() => {
      loadWithPreset();
      expect(mockBotService.presets().length).toBe(1);

      component.onDeletePreset('p1');

      const req = httpMock.expectOne('/api/v1/mock-bot/presets/p1');
      expect(req.request.method).toBe('DELETE');
      req.flush(null);
      tick();

      expect(mockBotService.presets().length).toBe(0);
    }));

    it('onRenamePreset PATCHes the row and updates the local list', fakeAsync(() => {
      loadWithPreset();

      component.onRenamePreset('p1', 'Renamed');

      const req = httpMock.expectOne('/api/v1/mock-bot/presets/p1');
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({ name: 'Renamed' });
      req.flush({ ...samplePreset, name: 'Renamed' });
      tick();

      expect(mockBotService.presets()[0].name).toBe('Renamed');
    }));

    it('onSaveAsPreset posts the current working area as a new preset', fakeAsync(() => {
      loadWithPreset();
      const promptSpy = jest
        .spyOn(window, 'prompt')
        .mockReturnValue('My new preset');
      component.onAddButton();
      component.onEditButton(0, 'title', 'Hi');
      component.onEditButton(0, 'callbackData', 'hi');

      component.onSaveAsPreset();

      expect(promptSpy).toHaveBeenCalled();
      const req = httpMock.expectOne('/api/v1/mock-bot/presets');
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({
        name: 'My new preset',
        buttons: [{ title: 'Hi', callbackData: 'hi' }],
      });
      req.flush(
        {
          id: 'p-new',
          name: 'My new preset',
          buttons: [{ title: 'Hi', callbackData: 'hi' }],
          ownerId: 'admin-1',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
        { status: 201, statusText: 'Created' },
      );
      tick();

      expect(mockBotService.presets().length).toBe(2);
      expect(mockBotService.presets()[0].name).toBe('My new preset');
      promptSpy.mockRestore();
    }));

    it('onLoadPreset marks the working area as bound to that preset', fakeAsync(() => {
      loadWithPreset();

      component.onLoadPreset(samplePreset);

      expect(component.loadedPresetId()).toBe('p1');

      component.onClearDraft();

      expect(component.loadedPresetId()).toBeNull();
    }));

    it('onUpdateLoadedPreset PATCHes buttons back into the loaded preset', fakeAsync(() => {
      loadWithPreset();
      component.onLoadPreset(samplePreset);
      component.onEditButton(0, 'title', 'Yep');

      component.onUpdateLoadedPreset();

      const req = httpMock.expectOne('/api/v1/mock-bot/presets/p1');
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({
        buttons: [
          { title: 'Yep', callbackData: 'yes' },
          { title: 'No', callbackData: 'no' },
        ],
      });
      req.flush({
        ...samplePreset,
        buttons: [
          { title: 'Yep', callbackData: 'yes' },
          { title: 'No', callbackData: 'no' },
        ],
      });
      tick();

      expect(mockBotService.presets()[0].buttons[0].title).toBe('Yep');
    }));

    it('Сохранить изменения button appears only after loading a preset', fakeAsync(() => {
      loadWithPreset();
      component.onSelectConversation('user1');
      httpMock
        .expectOne('/api/v1/mock-bot/conversations/user1/messages')
        .flush([]);
      tick();
      component.onAddButton();
      component.onEditButton(0, 'title', 'Hi');
      component.onEditButton(0, 'callbackData', 'hi');
      fixture.detectChanges();

      let compiled = fixture.nativeElement as HTMLElement;
      expect(
        Array.from(compiled.querySelectorAll('button')).find(
          (b) => b.textContent?.trim() === 'Сохранить изменения',
        ),
      ).toBeUndefined();

      component.onLoadPreset(samplePreset);
      fixture.detectChanges();
      compiled = fixture.nativeElement as HTMLElement;
      const saveBtn = Array.from(compiled.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Сохранить изменения',
      );
      expect(saveBtn).toBeDefined();
    }));
  });

  describe('channel badges, sender labels and identity coloring', () => {
    /** Boot, flush the conversations list, open `user1`, flush its history. */
    function openWith(messages: ConversationMessage[]): HTMLElement {
      jest
        .spyOn(mockBotService, 'connectStream')
        .mockReturnValue(new Subject<MockBotStreamEvent>().asObservable());
      fixture.detectChanges();
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();

      component.onSelectConversation('user1');
      httpMock
        .expectOne('/api/v1/mock-bot/conversations/user1/messages')
        .flush(messages);
      tick();
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      fixture.detectChanges();

      return fixture.nativeElement as HTMLElement;
    }

    const telegramIncoming: ConversationMessage = {
      id: 'tg-in',
      conversationId: 'conv1',
      senderRole: 'USER',
      content: 'Hi from Telegram',
      buttons: null,
      channel: 'TELEGRAM',
      botName: 'Support Bot',
      operatorEmail: null,
      replyTo: null,
      deliveredTo: ['TELEGRAM'],
      deliveryErrors: [],
      readAt: null,
      createdAt: '2026-01-01T00:20:00Z',
    };

    const operatorReply: ConversationMessage = {
      id: 'op-out',
      conversationId: 'conv1',
      senderRole: 'BOT',
      content: 'Operator reply',
      buttons: null,
      channel: 'WEB',
      botName: null,
      operatorEmail: 'admin@kaufman.bot',
      replyTo: null,
      deliveredTo: ['WEB'],
      deliveryErrors: [],
      readAt: null,
      createdAt: '2026-01-01T00:21:00Z',
    };

    const identityClasses = (element: Element): string[] =>
      Array.from(element.classList).filter((name) =>
        name.startsWith('msg-identity-'),
      );

    it('shows the source badge on an incoming Telegram message', fakeAsync(() => {
      const compiled = openWith([telegramIncoming]);
      const message = compiled.querySelector('.message');

      expect(
        message?.querySelector('.channel-badge')?.textContent?.trim(),
      ).toBe('из Telegram · Support Bot');
      expect(message?.querySelector('.sender')?.textContent?.trim()).toBe(
        'Пользователь',
      );
    }));

    it('signs a console reply with the operator and shows its delivery badge', fakeAsync(() => {
      const compiled = openWith([operatorReply]);
      const message = compiled.querySelector('.message');

      expect(message?.querySelector('.sender')?.textContent?.trim()).toBe(
        'admin@kaufman.bot',
      );
      expect(
        message?.querySelector('.channel-badge')?.textContent?.trim(),
      ).toBe('доставлено в веб');
    }));

    it('colors messages passed through different bots differently', fakeAsync(() => {
      const otherBot: ConversationMessage = {
        ...telegramIncoming,
        id: 'tg-in-2',
        botName: 'Sales Bot',
      };
      const compiled = openWith([telegramIncoming, otherBot]);
      const [first, second] = Array.from(compiled.querySelectorAll('.message'));

      const firstClass = identityClasses(first);
      const secondClass = identityClasses(second);
      expect(firstClass.length).toBe(1);
      expect(secondClass.length).toBe(1);
      // Two bots → two palette slots: visually distinct, not only by badge text.
      expect(firstClass[0]).not.toBe(secondClass[0]);
    }));

    it('marks the last-message channel in the conversation list', fakeAsync(() => {
      jest
        .spyOn(mockBotService, 'connectStream')
        .mockReturnValue(new Subject<MockBotStreamEvent>().asObservable());
      fixture.detectChanges();
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      fixture.detectChanges();

      const items =
        fixture.nativeElement.querySelectorAll('.conversation-item');
      expect(items[0].querySelector('.conv-channel')?.textContent?.trim()).toBe(
        'веб-чат',
      );
      const telegramMark = items[1].querySelector('.conv-channel');
      expect(telegramMark?.textContent?.trim()).toBe('Telegram');
      expect(telegramMark?.classList.contains('telegram')).toBe(true);
    }));

    it('renders a legacy message without a badge', fakeAsync(() => {
      const legacy: ConversationMessage = {
        ...mockMessages[0],
        id: 'legacy-1',
        channel: null,
        botName: null,
        operatorEmail: null,
      };
      const compiled = openWith([legacy]);
      const message = compiled.querySelector('.message');

      expect(message?.querySelector('.channel-badge')).toBeNull();
      expect(message?.querySelector('.sender')?.textContent?.trim()).toBe(
        'Пользователь',
      );
    }));
  });

  describe('reply mode and quotes', () => {
    const userText: ConversationMessage = {
      id: 'u-1',
      conversationId: 'conv1',
      senderRole: 'USER',
      content: 'Question about the order',
      buttons: null,
      channel: 'TELEGRAM',
      botName: 'Support Bot',
      operatorEmail: null,
      replyTo: null,
      deliveredTo: ['TELEGRAM'],
      deliveryErrors: [],
      readAt: null,
      createdAt: '2026-01-01T00:30:00Z',
    };

    const quotedReply: ConversationMessage = {
      id: 'bot-2',
      conversationId: 'conv1',
      senderRole: 'BOT',
      content: 'Here is the answer',
      buttons: null,
      channel: 'WEB',
      botName: null,
      operatorEmail: 'admin@kaufman.bot',
      replyTo: {
        id: 'u-1',
        senderRole: 'USER',
        content: 'Question about the order',
      },
      deliveredTo: ['WEB'],
      deliveryErrors: [],
      readAt: null,
      createdAt: '2026-01-01T00:31:00Z',
    };

    /** Boot, select `user1` with an empty history flush. */
    function openConversation(): void {
      jest
        .spyOn(mockBotService, 'connectStream')
        .mockReturnValue(new Subject<MockBotStreamEvent>().asObservable());
      fixture.detectChanges();
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      component.onSelectConversation('user1');
      httpMock
        .expectOne('/api/v1/mock-bot/conversations/user1/messages')
        .flush([]);
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      fixture.detectChanges();
    }

    it('«Ответить» puts the composer into reply mode showing the quote', fakeAsync(() => {
      openConversation();
      mockBotService.messages.set([userText]);
      fixture.detectChanges();

      const compiled = fixture.nativeElement as HTMLElement;
      const trigger = compiled.querySelector<HTMLButtonElement>(
        '.message .reply-trigger',
      );
      expect(trigger).toBeTruthy();
      trigger!.click();
      fixture.detectChanges();

      expect(component.replyTarget()?.id).toBe('u-1');
      const indicator = compiled.querySelector('.reply-target');
      expect(indicator?.textContent).toContain('Question about the order');
    }));

    it('canceling reply mode clears the target', fakeAsync(() => {
      openConversation();
      component.onStartReply(userText);
      expect(component.replyTarget()).not.toBeNull();

      component.onCancelReply();

      expect(component.replyTarget()).toBeNull();
      fixture.detectChanges();
      expect(
        (fixture.nativeElement as HTMLElement).querySelector('.reply-target'),
      ).toBeNull();
    }));

    it('a reply sent in reply mode carries replyToMessageId and resets the mode', fakeAsync(() => {
      openConversation();
      component.onStartReply(userText);
      component.replyText = 'Answer';

      component.onSendReply();

      const req = httpMock.expectOne(
        '/api/v1/mock-bot/conversations/user1/messages',
      );
      expect(req.request.body).toEqual({
        content: 'Answer',
        replyToMessageId: 'u-1',
      });
      req.flush(
        {
          ...quotedReply,
          content: 'Answer',
        },
        { status: 201, statusText: 'Created' },
      );
      tick();
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();

      // One-shot: the mode is consumed by the successful send.
      expect(component.replyTarget()).toBeNull();
      expect(component.replyText).toBe('');
    }));

    it('reply mode resets when the operator switches conversations', fakeAsync(() => {
      openConversation();
      component.onStartReply(userText);
      expect(component.replyTarget()).not.toBeNull();

      component.onSelectConversation('user2');
      httpMock
        .expectOne('/api/v1/mock-bot/conversations/user2/messages')
        .flush([]);
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();

      expect(component.replyTarget()).toBeNull();
    }));

    it('renders the quote block above a quoted reply, none on a plain one', fakeAsync(() => {
      openConversation();
      mockBotService.messages.set([quotedReply]);
      fixture.detectChanges();

      const compiled = fixture.nativeElement as HTMLElement;
      const quote = compiled.querySelector('.quote');
      expect(quote).toBeTruthy();
      expect(quote?.textContent).toContain('Пользователь');
      expect(quote?.textContent).toContain('Question about the order');

      mockBotService.messages.set([
        { ...quotedReply, id: 'bot-3', replyTo: null },
      ]);
      fixture.detectChanges();
      expect(compiled.querySelector('.quote')).toBeNull();
    }));

    it('SSE reply renders the quote and the dual-delivery badge', fakeAsync(() => {
      const stream = new Subject<MockBotStreamEvent>();
      jest
        .spyOn(mockBotService, 'connectStream')
        .mockReturnValue(stream.asObservable());
      fixture.detectChanges();
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      component.onSelectConversation('user1');
      httpMock
        .expectOne('/api/v1/mock-bot/conversations/user1/messages')
        .flush([]);
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      fixture.detectChanges();

      stream.next({
        messageId: 'sse-1',
        conversationId: 'conv1',
        userId: 'user1',
        senderRole: 'BOT',
        content: 'Quoted answer',
        buttons: null,
        channel: 'TELEGRAM',
        botName: 'Support Bot',
        operatorEmail: 'admin@kaufman.bot',
        replyTo: {
          id: 'u-1',
          senderRole: 'USER',
          content: 'Question about the order',
        },
        deliveredTo: ['WEB', 'TELEGRAM'],
        createdAt: '2026-01-01T00:40:00Z',
      });
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      fixture.detectChanges();

      const compiled = fixture.nativeElement as HTMLElement;
      const message = compiled.querySelector('.message');
      expect(message?.querySelector('.quote')?.textContent).toContain(
        'Question about the order',
      );
      expect(
        message?.querySelector('.channel-badge')?.textContent?.trim(),
      ).toBe('доставлено в веб + Telegram · Support Bot');
    }));
  });

  describe('edit events (chat-message-editing)', () => {
    /** Boot the component, select user1 and flush the initial state. */
    function openUser1(stream: Subject<MockBotStreamEvent>): void {
      jest
        .spyOn(mockBotService, 'connectStream')
        .mockReturnValue(stream.asObservable());
      fixture.detectChanges();
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      component.onSelectConversation('user1');
      httpMock
        .expectOne('/api/v1/mock-bot/conversations/user1/messages')
        .flush([]);
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      fixture.detectChanges();
    }

    const wizardStepEvent = (
      content: string,
      edited: boolean,
    ): MockBotStreamEvent => ({
      messageId: 'msg-wiz',
      conversationId: 'conv1',
      userId: 'user1',
      senderRole: 'BOT',
      content,
      buttons: [{ title: 'Тверь', callbackData: 'taxi:to:c-tvr' }],
      channel: 'WEB',
      botName: null,
      operatorEmail: null,
      edited,
      createdAt: '2026-01-01T00:11:00Z',
    });

    it('replaces the wizard row in place on an edit event without adding a new row', fakeAsync(() => {
      const stream = new Subject<MockBotStreamEvent>();
      openUser1(stream);

      // The step screen arrives as a regular message first.
      stream.next(wizardStepEvent('Шаг 1/6: Откуда едем?', false));
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      expect(mockBotService.messages().length).toBe(1);

      stream.next(wizardStepEvent('Шаг 2/6: Куда едем?', true));
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      fixture.detectChanges();

      const messages = mockBotService.messages();
      expect(messages.length).toBe(1);
      expect(messages[0].content).toBe('Шаг 2/6: Куда едем?');
      expect(messages[0].buttons?.[0].callbackData).toBe('taxi:to:c-tvr');
    }));

    it('keeps a single row across a series of edits', fakeAsync(() => {
      const stream = new Subject<MockBotStreamEvent>();
      openUser1(stream);

      stream.next(wizardStepEvent('Шаг 1/6: Откуда едем?', false));
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();

      stream.next(wizardStepEvent('Шаг 3/6: Время выезда?', true));
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      stream.next(wizardStepEvent('Шаг 4/6: Сколько человек поедет?', true));
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      fixture.detectChanges();

      const messages = mockBotService.messages();
      expect(messages.length).toBe(1);
      expect(messages[0].content).toBe('Шаг 4/6: Сколько человек поедет?');
    }));
  });

  describe('delivery error visibility (design D13)', () => {
    /** Boot the component, select user1 and flush the initial state. */
    function openUser1(stream: Subject<MockBotStreamEvent>): void {
      jest
        .spyOn(mockBotService, 'connectStream')
        .mockReturnValue(stream.asObservable());
      fixture.detectChanges();
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      component.onSelectConversation('user1');
      httpMock
        .expectOne('/api/v1/mock-bot/conversations/user1/messages')
        .flush([]);
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      fixture.detectChanges();
    }

    const failedReply: ConversationMessage = {
      id: 'msg-fail',
      conversationId: 'conv1',
      senderRole: 'BOT',
      content: '',
      buttons: [{ title: 'Да', callbackData: 'yes' }],
      channel: 'TELEGRAM',
      botName: null,
      operatorEmail: 'admin@kaufman.bot',
      replyTo: null,
      deliveredTo: ['WEB'],
      deliveryErrors: [
        {
          channel: 'TELEGRAM',
          error: 'Bad Request: message text is empty',
          createdAt: '2026-01-01T00:12:00Z',
        },
      ],
      readAt: null,
      createdAt: '2026-01-01T00:12:00Z',
    };

    it('shows the full technical delivery error from history under the message', fakeAsync(() => {
      jest
        .spyOn(mockBotService, 'connectStream')
        .mockReturnValue(new Subject<MockBotStreamEvent>().asObservable());
      fixture.detectChanges();
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      component.onSelectConversation('user1');
      httpMock
        .expectOne('/api/v1/mock-bot/conversations/user1/messages')
        .flush([failedReply]);
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      fixture.detectChanges();

      const compiled = fixture.nativeElement as HTMLElement;
      const block = compiled.querySelector('.delivery-error');
      expect(block).toBeTruthy();
      expect(
        block?.querySelector('.delivery-error-title')?.textContent?.trim(),
      ).toBe('Ошибка доставки (Telegram)');
      // The operator sees the raw technical text, not a sanitized notice.
      expect(
        block?.querySelector('.delivery-error-text')?.textContent?.trim(),
      ).toBe('Bad Request: message text is empty');
    }));

    it('attaches a delivery-error SSE event to the existing row without adding a new one', fakeAsync(() => {
      const stream = new Subject<MockBotStreamEvent>();
      openUser1(stream);

      // The reply arrives first, delivery fails a moment later.
      stream.next({
        messageId: 'msg-fail',
        conversationId: 'conv1',
        userId: 'user1',
        senderRole: 'BOT',
        content: '',
        buttons: [{ title: 'Да', callbackData: 'yes' }],
        channel: 'TELEGRAM',
        botName: null,
        operatorEmail: 'admin@kaufman.bot',
        createdAt: '2026-01-01T00:12:00Z',
      });
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();

      stream.next({
        messageId: 'msg-fail',
        conversationId: 'conv1',
        userId: 'user1',
        senderRole: 'BOT',
        content: '',
        buttons: null,
        channel: null,
        botName: null,
        operatorEmail: null,
        deliveryError: {
          channel: 'TELEGRAM',
          error: 'Bad Request: message text is empty',
          createdAt: '2026-01-01T00:13:00Z',
        },
        createdAt: '2026-01-01T00:13:00Z',
      });
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      fixture.detectChanges();

      const messages = mockBotService.messages();
      expect(messages.length).toBe(1);
      expect(messages[0].deliveryErrors).toEqual([
        {
          channel: 'TELEGRAM',
          error: 'Bad Request: message text is empty',
          createdAt: '2026-01-01T00:13:00Z',
        },
      ]);
      const compiled = fixture.nativeElement as HTMLElement;
      expect(compiled.querySelector('.delivery-error')).toBeTruthy();
    }));

    it('renders the send error inline when the reply is rejected and clears it on the next send', fakeAsync(() => {
      jest
        .spyOn(mockBotService, 'connectStream')
        .mockReturnValue(new Subject<MockBotStreamEvent>().asObservable());
      fixture.detectChanges();
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      component.onSelectConversation('user1');
      httpMock
        .expectOne('/api/v1/mock-bot/conversations/user1/messages')
        .flush([]);
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      fixture.detectChanges();

      // First send: the backend rejects the reply (400).
      component.replyText = 'Reply without text';
      component.onSendReply();
      const rejected = httpMock.expectOne(
        '/api/v1/mock-bot/conversations/user1/messages',
      );
      rejected.flush(
        { message: 'Ответ не может быть пустым без кнопок.' },
        { status: 400, statusText: 'Bad Request' },
      );
      tick();
      fixture.detectChanges();

      let compiled = fixture.nativeElement as HTMLElement;
      expect(compiled.querySelector('.send-error')?.textContent?.trim()).toBe(
        'Ответ не может быть пустым без кнопок.',
      );
      expect(component.sending()).toBe(false);

      // A fresh send clears the stale error while it is in flight.
      component.replyText = 'Valid reply';
      component.onSendReply();
      fixture.detectChanges();
      expect(compiled.querySelector('.send-error')).toBeNull();

      const retry = httpMock.expectOne(
        '/api/v1/mock-bot/conversations/user1/messages',
      );
      retry.flush(
        { ...failedReply, id: 'msg-ok', content: 'Valid reply' },
        { status: 201, statusText: 'Created' },
      );
      tick();
      httpMock
        .expectOne('/api/v1/mock-bot/conversations')
        .flush(mockConversations);
      tick();
      fixture.detectChanges();

      compiled = fixture.nativeElement as HTMLElement;
      expect(compiled.querySelector('.send-error')).toBeNull();
    }));
  });
});
