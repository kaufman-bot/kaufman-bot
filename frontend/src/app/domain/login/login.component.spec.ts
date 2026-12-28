import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionService } from '../../session.service';
import { LoginComponent } from './login.component';
import { TelegramLoginService } from './telegram-login.service';

describe('LoginComponent', () => {
  let component: LoginComponent;
  let fixture: ComponentFixture<LoginComponent>;
  let sessionSpy: {
    storedApiKey: jest.Mock;
    isAuthenticated: jest.Mock;
    login: jest.Mock;
  };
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
    sessionSpy = {
      storedApiKey: jest.fn().mockReturnValue(null),
      isAuthenticated: jest.fn().mockReturnValue(false),
      login: jest.fn(),
    };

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
      imports: [LoginComponent],
      providers: [
        provideRouter([]),
        { provide: SessionService, useValue: sessionSpy },
        { provide: TelegramLoginService, useValue: telegramLoginSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('should load telegram login config on init', () => {
    fixture.detectChanges();

    expect(telegramLoginSpy.loadConfig).toHaveBeenCalled();
  });

  it('should hide telegram login button when disabled', () => {
    telegramLoginSpy.enabled.mockReturnValue(false);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.btn-telegram')).toBeFalsy();
  });

  it('should show telegram login button when enabled and unauthenticated', () => {
    sessionSpy.isAuthenticated.mockReturnValue(false);
    telegramLoginSpy.enabled.mockReturnValue(true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const btn = compiled.querySelector('.btn-telegram') as HTMLButtonElement;
    expect(btn).toBeTruthy();
    expect(btn.textContent).toContain('Войти с помощью Telegram');
  });

  it('should hide telegram login button for authenticated users', () => {
    sessionSpy.isAuthenticated.mockReturnValue(true);
    telegramLoginSpy.enabled.mockReturnValue(true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.btn-telegram')).toBeFalsy();
  });

  it('should call startLogin on telegram login button click', () => {
    telegramLoginSpy.enabled.mockReturnValue(true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const btn = compiled.querySelector('.btn-telegram') as HTMLButtonElement;
    btn.click();
    fixture.detectChanges();

    expect(telegramLoginSpy.startLogin).toHaveBeenCalled();
  });

  it('should disable telegram login button and show waiting status', () => {
    telegramLoginSpy.enabled.mockReturnValue(true);
    telegramLoginSpy.isWaiting.mockReturnValue(true);
    telegramLoginSpy.status.mockReturnValue('waiting');
    telegramLoginSpy.botName.mockReturnValue('Auth Bot');
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const btn = compiled.querySelector('.btn-telegram') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(compiled.querySelector('.telegram-status')?.textContent).toContain(
      'Auth Bot',
    );
  });

  it('should show telegram login error message', () => {
    telegramLoginSpy.enabled.mockReturnValue(true);
    telegramLoginSpy.status.mockReturnValue('error');
    telegramLoginSpy.error.mockReturnValue(
      'Время ожидания входа через Telegram истекло.',
    );
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.telegram-error')?.textContent).toContain(
      'истекло',
    );
  });
});
