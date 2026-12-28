import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TelegramLoginService } from '../domain/login/telegram-login.service';
import { SessionService } from '../session.service';
import { NavbarComponent } from './navbar.component';

describe('NavbarComponent', () => {
  let component: NavbarComponent;
  let fixture: ComponentFixture<NavbarComponent>;
  let sessionService: SessionService;
  let telegramLoginSpy: {
    enabled: jest.Mock;
    isWaiting: jest.Mock;
    status: jest.Mock;
    error: jest.Mock;
    botName: jest.Mock;
    botUsername: jest.Mock;
    loadConfig: jest.Mock;
    startLogin: jest.Mock;
  };

  beforeEach(async () => {
    const sessionSpy = {
      isAuthenticated: jest.fn().mockReturnValue(false),
      isAdmin: jest.fn().mockReturnValue(false),
      isTelegramTarget: jest.fn().mockReturnValue(false),
      profile: jest.fn().mockReturnValue(null),
      logout: jest.fn(),
      launchTelegram: jest.fn(),
    } as unknown as SessionService;

    telegramLoginSpy = {
      enabled: jest.fn().mockReturnValue(false),
      isWaiting: jest.fn().mockReturnValue(false),
      status: jest.fn().mockReturnValue('idle'),
      error: jest.fn().mockReturnValue(null),
      botName: jest.fn().mockReturnValue(null),
      botUsername: jest.fn().mockReturnValue(null),
      loadConfig: jest.fn(),
      startLogin: jest.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [NavbarComponent],
      providers: [
        provideRouter([]),
        { provide: SessionService, useValue: sessionSpy },
        { provide: TelegramLoginService, useValue: telegramLoginSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(NavbarComponent);
    component = fixture.componentInstance;
    sessionService = TestBed.inject(SessionService);
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should call session.logout on logout', () => {
    component.onLogout();
    expect(sessionService.logout).toHaveBeenCalled();
  });

  it('should show login link when not authenticated', () => {
    (sessionService.isAuthenticated as jest.Mock).mockReturnValue(false);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.btn-login')).toBeTruthy();
  });

  it('should show logout button when authenticated', () => {
    (sessionService.isAuthenticated as jest.Mock).mockReturnValue(true);
    (sessionService.profile as jest.Mock).mockReturnValue({
      user: { email: 'test@example.com' },
    });
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.btn-logout')).toBeTruthy();
    expect(compiled.querySelector('.user-email')?.textContent).toContain(
      'test@example.com',
    );
  });

  it('should show chat link when authenticated', () => {
    (sessionService.isAuthenticated as jest.Mock).mockReturnValue(true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const links = compiled.querySelectorAll('a');
    const chatLink = Array.from(links).find((l) =>
      l.textContent?.includes('Чат с ботом'),
    );
    expect(chatLink).toBeTruthy();
  });

  it('should show mock-bot link when admin', () => {
    (sessionService.isAuthenticated as jest.Mock).mockReturnValue(true);
    (sessionService.isAdmin as jest.Mock).mockReturnValue(true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const links = compiled.querySelectorAll('a');
    const mockBotLink = Array.from(links).find((l) =>
      l.textContent?.includes('Мок-сервер'),
    );
    expect(mockBotLink).toBeTruthy();
  });

  it('should show taxi link when admin', () => {
    (sessionService.isAuthenticated as jest.Mock).mockReturnValue(true);
    (sessionService.isAdmin as jest.Mock).mockReturnValue(true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const links = compiled.querySelectorAll('a');
    const taxiLink = Array.from(links).find((l) =>
      l.textContent?.includes('Такси'),
    );
    expect(taxiLink).toBeTruthy();
  });

  it('should not show taxi link when not admin', () => {
    (sessionService.isAuthenticated as jest.Mock).mockReturnValue(true);
    (sessionService.isAdmin as jest.Mock).mockReturnValue(false);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const links = compiled.querySelectorAll('a');
    const taxiLink = Array.from(links).find((l) =>
      l.textContent?.includes('Такси'),
    );
    expect(taxiLink).toBeFalsy();
  });

  it('should not show mock-bot link when not admin', () => {
    (sessionService.isAuthenticated as jest.Mock).mockReturnValue(true);
    (sessionService.isAdmin as jest.Mock).mockReturnValue(false);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const links = compiled.querySelectorAll('a');
    const mockBotLink = Array.from(links).find((l) =>
      l.textContent?.includes('Мок-сервер'),
    );
    expect(mockBotLink).toBeFalsy();
  });

  it('should display site name in brand', () => {
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.brand-text')?.textContent).toContain(
      'Kaufman Bot',
    );
  });

  it('should show launch-tg button when user target is a bot', () => {
    (sessionService.isAuthenticated as jest.Mock).mockReturnValue(true);
    (sessionService.isTelegramTarget as jest.Mock).mockReturnValue(true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.btn-launch-tg')).toBeTruthy();
  });

  it('should NOT show launch-tg button when target is mock', () => {
    (sessionService.isAuthenticated as jest.Mock).mockReturnValue(true);
    (sessionService.isTelegramTarget as jest.Mock).mockReturnValue(false);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.btn-launch-tg')).toBeFalsy();
  });

  it('should call session.launchTelegram on button click', () => {
    (sessionService.isAuthenticated as jest.Mock).mockReturnValue(true);
    (sessionService.isTelegramTarget as jest.Mock).mockReturnValue(true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const btn = compiled.querySelector('.btn-launch-tg') as HTMLButtonElement;
    btn.click();
    fixture.detectChanges();

    expect(sessionService.launchTelegram).toHaveBeenCalled();
  });

  it('should load telegram login config on init', () => {
    fixture.detectChanges();

    expect(telegramLoginSpy.loadConfig).toHaveBeenCalled();
  });

  it('should show telegram login button next to login when enabled', () => {
    (sessionService.isAuthenticated as jest.Mock).mockReturnValue(false);
    telegramLoginSpy.enabled.mockReturnValue(true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.btn-login')).toBeTruthy();
    const btn = compiled.querySelector(
      '.btn-telegram-login',
    ) as HTMLButtonElement;
    expect(btn).toBeTruthy();
    expect(btn.textContent).toContain('Войти с помощью Telegram');
  });

  it('should hide telegram login button when disabled', () => {
    (sessionService.isAuthenticated as jest.Mock).mockReturnValue(false);
    telegramLoginSpy.enabled.mockReturnValue(false);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.btn-telegram-login')).toBeFalsy();
  });

  it('should hide telegram login button for authenticated users', () => {
    (sessionService.isAuthenticated as jest.Mock).mockReturnValue(true);
    telegramLoginSpy.enabled.mockReturnValue(true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.btn-telegram-login')).toBeFalsy();
  });

  it('should call startLogin on telegram login button click', () => {
    (sessionService.isAuthenticated as jest.Mock).mockReturnValue(false);
    telegramLoginSpy.enabled.mockReturnValue(true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const btn = compiled.querySelector(
      '.btn-telegram-login',
    ) as HTMLButtonElement;
    btn.click();
    fixture.detectChanges();

    expect(telegramLoginSpy.startLogin).toHaveBeenCalled();
  });

  it('should disable the telegram login button and show waiting status', () => {
    (sessionService.isAuthenticated as jest.Mock).mockReturnValue(false);
    telegramLoginSpy.enabled.mockReturnValue(true);
    telegramLoginSpy.isWaiting.mockReturnValue(true);
    telegramLoginSpy.status.mockReturnValue('waiting');
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const btn = compiled.querySelector(
      '.btn-telegram-login',
    ) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(
      compiled.querySelector('.telegram-login-status')?.textContent,
    ).toContain('Ожидание');
  });

  it('should show the telegram login error message', () => {
    (sessionService.isAuthenticated as jest.Mock).mockReturnValue(false);
    telegramLoginSpy.enabled.mockReturnValue(true);
    telegramLoginSpy.status.mockReturnValue('error');
    telegramLoginSpy.error.mockReturnValue(
      'Время ожидания входа через Telegram истекло.',
    );
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(
      compiled.querySelector('.telegram-login-error')?.textContent,
    ).toContain('истекло');
  });
});
