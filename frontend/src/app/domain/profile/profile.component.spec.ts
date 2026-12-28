import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SessionService } from '../../session.service';
import { ProfileComponent } from './profile.component';

describe('ProfileComponent', () => {
  let fixture: ComponentFixture<ProfileComponent>;
  let sessionSpy: {
    profile: jest.Mock;
    isTelegramTarget: jest.Mock;
    launchTelegram: jest.Mock;
  };

  const makeProfile = (overrides: Record<string, unknown> = {}) => ({
    user: {
      id: 'user-1',
      email: 'user@example.com',
      role: 'USER',
      isActive: true,
      timezone: 'Europe/Moscow',
      telegramBotId: 'bot-1',
      telegramBotName: 'Support Bot',
      ...overrides,
    },
    apiKey: {
      id: 'key-1',
      name: 'Test Key',
      key: 'sk-…',
      isActive: true,
      expiresAt: null,
    },
  });

  beforeEach(async () => {
    sessionSpy = {
      profile: jest.fn().mockReturnValue(makeProfile()),
      isTelegramTarget: jest.fn().mockReturnValue(true),
      launchTelegram: jest.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [ProfileComponent],
      providers: [{ provide: SessionService, useValue: sessionSpy }],
    }).compileComponents();

    fixture = TestBed.createComponent(ProfileComponent);
  });

  function compiled(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  it('renders the account data', () => {
    fixture.detectChanges();

    expect(compiled().querySelector('.profile-email')?.textContent).toContain(
      'user@example.com',
    );
    expect(compiled().querySelector('.profile-role')?.textContent).toContain(
      'USER',
    );
    expect(
      compiled().querySelector('.telegram-bot-name')?.textContent,
    ).toContain('Support Bot');
  });

  it('calls session.launchTelegram when «Привязать Telegram» is clicked', () => {
    fixture.detectChanges();

    const button = compiled().querySelector(
      '.btn-bind-telegram',
    ) as HTMLButtonElement;
    expect(button).toBeTruthy();
    expect(button.disabled).toBe(false);
    expect(button.textContent).toContain('Привязать Telegram');

    button.click();
    fixture.detectChanges();

    expect(sessionSpy.launchTelegram).toHaveBeenCalled();
  });

  it('disables the bind button and explains why when target is mock-server', () => {
    sessionSpy.isTelegramTarget.mockReturnValue(false);
    sessionSpy.profile.mockReturnValue(
      makeProfile({ telegramBotId: null, telegramBotName: null }),
    );
    fixture.detectChanges();

    const button = compiled().querySelector(
      '.btn-bind-telegram',
    ) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(
      compiled().querySelector('.telegram-bot-name')?.textContent,
    ).toContain('Мок-сервер');
    expect(
      compiled().querySelector('.telegram-disabled-hint')?.textContent,
    ).toContain('Администратор');
  });
});
