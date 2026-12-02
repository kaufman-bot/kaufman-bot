# Design

## Context

Мотивация — в `proposal.md`. Текущее состояние, формирующее подход:

- В репозитории уже есть `.github/workflows/ci.yml` (push `main` + unit-тесты) и `e2e-prod.yml`. Новый воркфлоу не должен конфликтовать с ними и не должен зацикливать CI (`[skip ci]`, отдельный `concurrency`-group).
- OpenSpec живёт repo-local: корень `openspec/` подтверждён `openspec list --json` (`root.source: "nearest"`), схема `spec-driven`, CLI `@fission-ai/openspec@1.16.0`. На раннере его нужно ставить (`npm i -g @fission-ai/openspec`).
- Qoder-навыки/команды уже закоммичены: `.agents/skills/openspec-*` и `.qoder/commands/opsx/{propose,update,apply,archive}.md`. `qodercli` подхватывает `.qoder/commands` проекта, поэтому `/opsx:*` доступны в headless-режиме (`qoder -p '/opsx:propose ...'`).
- `QoderAI/qoder-action` ставит `qodercli`, конфигурирует авторизацию по `QODER_PERSONAL_ACCESS_TOKEN` и поднимает `qoder-github` MCP (`enable_qoder_github_mcp: true`), через который агент комментирует, создаёт ветки/PR и пушит. Экшен передаёт prompt в `-p`, extras — в `flags`.
- События GitHub: `issues types=[labeled]`, `issue_comment types=[created]`, `pull_request types=[closed]`. Для push в `main` из мерж-ивента используется отдельный job c `pull_request: closed`.

## Goals / Non-Goals

**Goals:**

- Один воркфлоу-файл с ветками-джобами под каждое событие; общий owner-gate.
- Связка issue ↔ change ↔ PR без внешней БД: имя чанжа кладётся в ветку (`openspec/<change>`) и в тело PR (`Closes #<issue>` + строка `OpenSpec-Change: <change>`), чтобы `update`/`apply`/`archive` находили контекст через `gh`.
- Ранний выход и явные сообщения об ошибке вместо молчаливых частичных изменений.

**Non-Goals:**

- Не реализуем мультипользовательский режим/аудит — рассчитано на одного хозяина репозитория.
- Не трогаем продуктовые спеки и приложение — меняются только CI/доки.
- Не внедряем ревью-бот (`/review-pr`) — скоуп строго OpenSpec-цикл.
- Не меняем существующие `ci.yml`/`e2e-prod.yml`, кроме случая, когда push-агента в `main` нужно явно исключить из их триггеров (решение ниже).

## Decisions

### D1. Один workflow `openspec-qoder.yml` с четырьмя job-ветками

Разделяем по `github.event_name`: `propose` (issues.labeled), `command` (issue_comment.created — маршрутизирует `update`/`apply` по префиксу `/qoder …`), `archive` (pull_request.closed с `merged == true`), плюс общий `preflight`-гейт (хозяин: `OWNER` или роль `admin` на репозиторий через API + секрет + App). Альтернатива — несколько файлов: отвергнута, т.к. дублирует owner-gate и установку openspec/qoder.

Каждый job стартует с guard-условия, поэтому чужие события и не-командные комментарии не тратят раннер и кредиты (см. требование «Запуск только по действиям хозяина»).

### D2. Команда в комментарии — префикс `/qoder`, а не `@qoder`

Хозяин зарезервировал `/qoder <sub> [text]`. `issue_comment` даёт весь body, поэтому парсим первые токены: `/qoder update …` → ветка update; `/qoder apply` → ветка apply; иначе — игнор. Отличает от built-in assistant-упоминаний `@qoder` и исключает ложные срабатывания на обычный текст. Альтернатива `@qoder`: совпала бы с дефолтным assistant-воркфлоу и требовала бы разбора упоминаний — отвергнута по явной просьбе пользователя.

### D3. Headless-вызов Qoder через `qoder-action`, git-операции — через `qoder-github` MCP + `gh`

Агент получает prompt с командами `/opsx:*` и контекстом issue (номер, title, body, все комментарии, собранные отдельным шагом `gh api`). Запись в репозиторий (создание ветки, commit, push, открытие PR) делает агент через MCP и `gh`, опираясь на права job (`contents/pull-requests/issues: write`). Для propose создаём ветку `openspec/<change>` от `main` и PR base=main.

### D4. Архив — прямой push в `main` с `[skip ci]` (выбор пользователя)

Ветка `archive` находит чанж по `OpenSpec-Change:` из тела смёрженного PR, чекаутит `main`, выполняет `openspec archive`-эквивалент через `/opsx:archive` (перенос в `archive/<date>-<name>` + синк дельт в `openspec/specs/`), коммитит с суффиксом `[skip ci]` и пушит в `main`. Это требует, чтобы в branch protection `main` был разрешён push для приложения/действий хозяина (задокументировано). Альтернатива — отдельный archive-PR: отвергнута пользователем в уточнении (выбран прямой коммит).

### D5. Совместимость с существующим CI

Прямой push в `main` триггерит `ci.yml` (`on: push: main`). Чтобы архивный коммит не гонял лишний CI, коммит несёт `[skip ci]` (GitHub уважает его для push-триггеров). Это же защищает от рекурсии собственных push.

### D6. Версионирование, секреты и модель

Пин: `uses: QoderAI/qoder-action@v0` + явный `qodercli_version: '0.1.18'` (дефолт экшена, «tested and optimized»). Токен только из `secrets.QODER_PERSONAL_ACCESS_TOKEN`. `preflight` проверяет непустоту секрета до вызова агента.

Модель фиксируем явно: на верхнем уровне воркфлоу объявляется `env: QODER_MODEL: efficient` (тир `Efficient`, ~0.3x кредитов), и каждый шаг `uses: QoderAI/qoder-action` передаёт `flags: '--model ${{ env.QODER_MODEL }} --yolo'` (флаг `--yolo` обоснован в D7). Выбор именно `flags`, а не `model`-входа: экшен прокидывает `flags` в `qodercli` как есть (`--model/--reasoning-effort/--context-window` из CLI-доков), это не требует отдельного входа. `--model` в qodercli применяется к сессии, а каждый CI-прогон — новая сессия, поэтому явная передача обязательна в каждом запуске; иначе будет fallback на модель по умолчанию (Smart Routing ~1.0x) и расход кредитов непредсказуем. Смена модели — правкой одной константы `QODER_MODEL`; для smoke-прогона значение можно переопределить входом `workflow_dispatch`.

### D7. Цикл вопрос-ответ через комментарии issue

Headless-режим qodercli (`-p`) не может задавать вопросы интерактивно: по CLI-докам всё, что требует подтверждения, авто-отклоняется, а вопрос в stdout не доходит до хозяина (живой прогон это подтвердил: агент задал вопрос и завершился без артефактов). Решения: (1) каждый вызов агента получает `--yolo` — в закреплённом qodercli 0.1.18 нет `--permission-mode`, но `--yolo`/`--dangerously-skip-permissions` есть; запрет `git`/`gh pr` обеспечивается промптом, раннер одноразовый; (2) аргумент slash-команды размещается на её же строке (`/opsx:propose <описание>`), иначе команда получает пустой аргумент и уходит в уточняющий вопрос; (3) тело issue и все комментарии воркфлоу добывает сам (`gh api`) и встраивает в промпт — агент не зависит от чтения GitHub; (4) если артефакты/изменения не появились, финальное assistant-сообщение извлекается из `output_file` (stream-json: `type=="assistant" && subtype=="message"`, `message.content[].type=="text"`) и публикуется в issue как комментарий-вопрос; (5) ответ хозяина — тот же `/qoder`-комментарий (новый маршрут `propose` из `issue_comment`), весь тред уходит агенту. Отвергнута альтернатива — чтобы агент сам комментировал вопросы через qoder-github MCP: менее детерминированно и зависит от поведения модели.

## Risks / Trade-offs

- [Qoder-кредиты тратятся на каждую команду] → owner-gate + префикс `/qoder` + guard на отсутствие PR; опциональный размер-лимит как в recipes (skip при большом диффе).
- [Прямой push в `main` может быть заблокирован protection] → инструкция явно требует разрешить push/обход для/actions-приложения; при отказе — fallback на отдельный archive-PR (задокументирован как запасной).
- [Агент может сделать нежелательный commit в head-ветку] → все ветки работают в изолированном runner-checkout, PR остаётся точкой ревью до мержа; archive выполняется только после фактического мержа (`merged == true`).
- [`e2e-prod.yml`/`ci.yml` и новый воркфлоу пересекаются по push в main] → `[skip ci]` на архивном коммите; отдельные `concurrency`-группы.
- [Зависимость от внешнего `qoderai` GitHub App] → проверка установки в `preflight` и понятная ошибка со ссылкой на доки.

## Migration Plan

1. Залить воркфлоу и доки обычным PR (это сам change), смёрдить.
2. Пройти `docs/openspec-github-actions.md`: установить App `qoderai`, завести secret, создать лейбл `openspec:propose`, настроить branch protection для push архивагента.
3. Smoke-test: демо-issue → лейбл → проверить propose-PR → `/qoder update`/`/qoder apply` → мерж → проверить архив в `main`.
4. Откат: удалить/задеизейблить воркфлоу (`workflow_dispatch` остаётся); изменения продукта отсутствуют, откат не затрагивает БД/ рантайм.

## Open Questions

- Нужен ли автоматический `/qoder apply` сразу после approve PR (сейчас — только по явной команде). Отложено: не меняет спеки/задачи.
- Точный текст archive-коммита и формат `OpenSpec-Change:` маркера можно унифицировать позже без влияния на поведение.
