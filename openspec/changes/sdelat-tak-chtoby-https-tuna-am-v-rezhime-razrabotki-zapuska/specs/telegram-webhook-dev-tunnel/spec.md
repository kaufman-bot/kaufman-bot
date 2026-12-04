# Spec Delta

## Purpose

Обеспечить автоматическую, воспроизводимую регистрацию Telegram вебхуков в dev-окружении через HTTPS-туннель tuna.am, поднимаемый самим backend-ом, без ручной настройки `TELEGRAM_WEBHOOK_BASE_URL`.

## ADDED Requirements

### Requirement: Автоматический dev-туннель для backend в режиме разработки
Система SHALL в dev-окружении автоматически поднимать HTTPS-туннель до порта, задаваемого переменной окружения `DEV_TUNNEL_PORT` (по умолчанию `4200`), и получать публичный URL, пригодный для регистрации Telegram вебхуков, когда `TELEGRAM_WEBHOOK_BASE_URL` не задан; порт туннеля не обязан совпадать с серверным портом backend.

#### Scenario: Dev-туннель поднимается при старте backend
- **WHEN** backend запускается с `NODE_ENV=development` и пустым `TELEGRAM_WEBHOOK_BASE_URL`
- **THEN** в логах backend появляется сообщение об успешном запуске туннеля с публичным `https://*.tuna.am` URL, и процесс туннеля остаётся живым, пока работает приложение

### Requirement: Регистрация вебхуков использует URL dev-туннеля
Система SHALL использовать базовый URL dev-туннеля для регистрации Telegram вебхуков всех активных ботов в dev-окружении.

#### Scenario: В dev-режиме вебхуки регистрируются по URL туннеля
- **WHEN** backend запускается в dev-режиме, dev-туннель успешно поднят и в БД есть хотя бы один активный Telegram-бот
- **THEN** `TelegramWebhookService` регистрирует для каждого активного бота вебхук по адресу `${tunnelBase}/api/telegram/webhook/<botId>` через Telegram Bot API `setWebhook` и пишет в лог сообщение об успешной регистрации

### Requirement: Prod и явный TELEGRAM_WEBHOOK_BASE_URL не зависят от туннеля
Система SHALL не запускать dev-туннель, когда явно задан `TELEGRAM_WEBHOOK_BASE_URL` или backend работает не в dev-режиме, и в этих случаях продолжать регистрацию вебхуков строго по `TELEGRAM_WEBHOOK_BASE_URL`.

#### Scenario: В prod-режиме и при явном base URL туннель не нужен
- **WHEN** backend запускается с `NODE_ENV != 'development'` или `TELEGRAM_WEBHOOK_BASE_URL` непустой
- **THEN** dev-туннель через tuna.am не запускается
- **AND** `TelegramWebhookService` при регистрации вебхуков использует URL `${TELEGRAM_WEBHOOK_BASE_URL}/api/telegram/webhook/<botId>` так же, как до внедрения dev-туннеля

### Requirement: Best-effort поведение при ошибках туннеля
Система SHALL обрабатывать ошибки запуска dev-туннеля и регистрации вебхуков как best-effort: backend продолжает запуск, а сбой явно отражается в логах.

#### Scenario: Ошибка туннеля не ломает старт приложения
- **WHEN** при запуске backend в dev-режиме tuna CLI отсутствует, завершается с ошибкой или не возвращает публичный URL
- **THEN** backend завершает bootstrap без падения
- **AND** регистрация вебхуков через dev-туннель не выполняется
- **AND** в логах появляется предупреждение с причиной сбоя, пригодное для диагностики разработчиком