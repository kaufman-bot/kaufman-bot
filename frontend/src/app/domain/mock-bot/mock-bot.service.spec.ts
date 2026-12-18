import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../session.service';
import { MockBotService } from './mock-bot.service';

describe('MockBotService', () => {
  let service: MockBotService;
  let httpMock: HttpTestingController;
  let sessionService: SessionService;

  beforeEach(() => {
    const sessionSpy = {
      apiKey: jest.fn().mockReturnValue('admin-api-key'),
    } as unknown as SessionService;

    TestBed.configureTestingModule({
      providers: [
        MockBotService,
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionService, useValue: sessionSpy },
      ],
    });

    service = TestBed.inject(MockBotService);
    httpMock = TestBed.inject(HttpTestingController);
    sessionService = TestBed.inject(SessionService);
  });

  afterEach(() => {
    httpMock.verify();
    service.disconnectStream();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('loadConversations', () => {
    it('should fetch conversations from GET /api/v1/mock-bot/conversations', () => {
      const mockConvs = [
        {
          id: 'conv1',
          userId: 'user1',
          userEmail: 'user1@test.com',
          lastMessage: 'Hello',
          lastMessageSenderRole: 'USER' as const,
          lastMessageChannel: 'TELEGRAM' as const,
          lastMessageAt: '2026-01-01T00:00:00Z',
          unreadCount: 2,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:05:00Z',
        },
      ];

      service.loadConversations().subscribe((convs) => {
        expect(convs).toEqual(mockConvs);
        expect(convs.length).toBe(1);
      });

      const req = httpMock.expectOne('/api/v1/mock-bot/conversations');
      expect(req.request.method).toBe('GET');
      req.flush(mockConvs);
    });

    it('should return empty array on error', () => {
      service.loadConversations().subscribe((convs) => {
        expect(convs).toEqual([]);
      });

      const req = httpMock.expectOne('/api/v1/mock-bot/conversations');
      req.error(new ProgressEvent('network error'));
    });
  });

  describe('loadMessages', () => {
    it('should fetch messages for a user from GET /api/v1/mock-bot/conversations/:userId/messages', () => {
      const mockMsgs = [
        {
          id: 'msg1',
          conversationId: 'conv1',
          senderRole: 'USER' as const,
          content: 'Hello',
          buttons: null,
          channel: 'WEB' as const,
          botName: null,
          operatorEmail: null,
          readAt: null,
          createdAt: '2026-01-01T00:00:00Z',
        },
      ];

      service.loadMessages('user1').subscribe((msgs) => {
        expect(msgs).toEqual(mockMsgs);
      });

      const req = httpMock.expectOne(
        '/api/v1/mock-bot/conversations/user1/messages',
      );
      expect(req.request.method).toBe('GET');
      req.flush(mockMsgs);
    });

    it('should return empty array on error', () => {
      service.loadMessages('user1').subscribe((msgs) => {
        expect(msgs).toEqual([]);
      });

      const req = httpMock.expectOne(
        '/api/v1/mock-bot/conversations/user1/messages',
      );
      req.error(new ProgressEvent('network error'));
    });
  });

  describe('sendReply', () => {
    it('should POST to /api/v1/mock-bot/conversations/:userId/messages', () => {
      const mockResponse = {
        id: 'reply1',
        conversationId: 'conv1',
        senderRole: 'BOT' as const,
        content: 'Bot reply',
        buttons: null,
        channel: 'WEB' as const,
        botName: null,
        operatorEmail: 'admin@kaufman.bot',
        readAt: null,
        createdAt: '2026-01-01T00:02:00Z',
      };

      service.sendReply('user1', '  Bot reply  ').subscribe((msg) => {
        expect(msg).toEqual(mockResponse);
      });

      const req = httpMock.expectOne(
        '/api/v1/mock-bot/conversations/user1/messages',
      );
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ content: 'Bot reply' });
      req.flush(mockResponse, { status: 201, statusText: 'Created' });
    });

    it('includes buttons in the body when the caller supplies them', () => {
      service
        .sendReply('user1', 'Choose', [
          { title: 'Yes', callbackData: 'yes' },
          { title: 'No', callbackData: 'no' },
        ])
        .subscribe();

      const req = httpMock.expectOne(
        '/api/v1/mock-bot/conversations/user1/messages',
      );
      expect(req.request.body).toEqual({
        content: 'Choose',
        buttons: [
          { title: 'Yes', callbackData: 'yes' },
          { title: 'No', callbackData: 'no' },
        ],
      });
      req.flush({ id: 'x' } as unknown as never, {
        status: 201,
        statusText: 'Created',
      });
    });

    it('includes replyToMessageId in the body when the caller replies to a message', () => {
      service.sendReply('user1', 'Answer', undefined, 'msg-u1').subscribe();

      const req = httpMock.expectOne(
        '/api/v1/mock-bot/conversations/user1/messages',
      );
      expect(req.request.body).toEqual({
        content: 'Answer',
        replyToMessageId: 'msg-u1',
      });
      req.flush({ id: 'x' } as unknown as never, {
        status: 201,
        statusText: 'Created',
      });
    });

    it('omits replyToMessageId when no reply target is set', () => {
      service.sendReply('user1', 'Answer').subscribe();

      const req = httpMock.expectOne(
        '/api/v1/mock-bot/conversations/user1/messages',
      );
      expect(req.request.body).toEqual({ content: 'Answer' });
      req.flush({ id: 'x' } as unknown as never, {
        status: 201,
        statusText: 'Created',
      });
    });

    it('propagates the HTTP error to the subscriber (design D13)', () => {
      // The console must see WHY a reply was rejected (e.g. a 400) instead
      // of silently treating it as sent — the service rethrows, the
      // component renders the message inline.
      let errorBody: unknown = null;
      let errored = false;
      service.sendReply('user1', 'test').subscribe({
        next: () => fail('next should not fire on error'),
        error: (err: { error?: { message?: unknown } }) => {
          errored = true;
          errorBody = err?.error?.message;
        },
      });

      const req = httpMock.expectOne(
        '/api/v1/mock-bot/conversations/user1/messages',
      );
      req.flush(
        { message: 'Ответ не может быть пустым без кнопок.' },
        { status: 400, statusText: 'Bad Request' },
      );

      expect(errored).toBe(true);
      expect(errorBody).toBe('Ответ не может быть пустым без кнопок.');
    });
  });

  describe('presets CRUD', () => {
    it('listPresets → GET /api/v1/mock-bot/presets', () => {
      const mockPresets = [
        {
          id: 'p1',
          name: 'Yes/No',
          buttons: [
            { title: 'Yes', callbackData: 'yes' },
            { title: 'No', callbackData: 'no' },
          ],
          ownerId: 'admin-1',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ];

      service.listPresets().subscribe((presets) => {
        expect(presets).toEqual(mockPresets);
      });

      const req = httpMock.expectOne('/api/v1/mock-bot/presets');
      expect(req.request.method).toBe('GET');
      req.flush(mockPresets);
    });

    it('listPresets resolves to [] on error (console must keep working)', () => {
      service.listPresets().subscribe((presets) => {
        expect(presets).toEqual([]);
      });

      const req = httpMock.expectOne('/api/v1/mock-bot/presets');
      req.error(new ProgressEvent('network error'));
    });

    it('createPets → POST /api/v1/mock-bot/presets with name and buttons', () => {
      service
        .createPreset('Greeting', [{ title: 'Hi', callbackData: 'hi' }])
        .subscribe();

      const req = httpMock.expectOne('/api/v1/mock-bot/presets');
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({
        name: 'Greeting',
        buttons: [{ title: 'Hi', callbackData: 'hi' }],
      });
      req.flush({ id: 'p2' }, { status: 201, statusText: 'Created' });
    });

    it('updatePreset → PATCH /api/v1/mock-bot/presets/:id with partial body', () => {
      service.updatePreset('p1', { name: 'Renamed' }).subscribe();

      const req = httpMock.expectOne('/api/v1/mock-bot/presets/p1');
      expect(req.request.method).toBe('PATCH');
      expect(req.request.body).toEqual({ name: 'Renamed' });
      req.flush({ id: 'p1', name: 'Renamed' });
    });

    it('deletePreset → DELETE /api/v1/mock-bot/presets/:id yields true', () => {
      let result: boolean | undefined;
      service.deletePreset('p1').subscribe((ok) => (result = ok));

      const req = httpMock.expectOne('/api/v1/mock-bot/presets/p1');
      expect(req.request.method).toBe('DELETE');
      req.flush(null);
      expect(result).toBe(true);
    });

    it('deletePreset yields false on error', () => {
      let result: boolean | undefined;
      service.deletePreset('p1').subscribe((ok) => (result = ok));

      const req = httpMock.expectOne('/api/v1/mock-bot/presets/p1');
      req.error(new ProgressEvent('network error'));
      expect(result).toBe(false);
    });
  });

  describe('selectConversation', () => {
    it('should set selectedUserId and load messages', () => {
      const mockMsgs = [
        {
          id: 'msg1',
          conversationId: 'conv1',
          senderRole: 'USER' as const,
          content: 'Hello',
          buttons: null,
          channel: 'WEB' as const,
          botName: null,
          operatorEmail: null,
          readAt: null,
          createdAt: '2026-01-01T00:00:00Z',
        },
      ];

      service.selectConversation('user1');
      expect(service.selectedUserId()).toBe('user1');

      const req = httpMock.expectOne(
        '/api/v1/mock-bot/conversations/user1/messages',
      );
      req.flush(mockMsgs);

      expect(service.messages().length).toBe(1);
    });
  });

  describe('connectStream', () => {
    it('should return empty observable when no API key', () => {
      (sessionService.apiKey as jest.Mock).mockReturnValue(null);

      let emitted = false;
      service.connectStream().subscribe({
        next: () => {
          emitted = true;
        },
      });

      expect(emitted).toBe(false);
    });

    it('should set connected signal to false initially', () => {
      expect(service.connected()).toBe(false);
    });
  });

  describe('signals', () => {
    it('should start with empty conversations', () => {
      expect(service.conversations()).toEqual([]);
    });

    it('should start with empty messages', () => {
      expect(service.messages()).toEqual([]);
    });

    it('should start with null selectedUserId', () => {
      expect(service.selectedUserId()).toBeNull();
    });
  });
});
