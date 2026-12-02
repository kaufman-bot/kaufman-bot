# Tasks

## 1. Каркас воркфлоу и propose-ветка

- [x] 1.1 Создать `.github/workflows/openspec-qoder.yml`: триггеры `issues: [labeled]`, `issue_comment: [created]`, `pull_request: [closed]` (+ `workflow_dispatch` для smoke-прогона), отдельная `concurrency`-группа, `permissions` (`contents/issues/pull-requests: write`, `id-token: write`) и верхнеуровневая `env: QODER_MODEL: efficient` (единая переменная модели, прокидывается в каждый вызов `QoderAI/qoder-action` через `flags: '--model ${{ env.QODER_MODEL }}'`); добавить job `preflight` (гейт `author_association == 'OWNER'`/actor-хозяин, проверка непустоты `secrets.QODER_PERSONAL_ACCESS_TOKEN`, установка `@fission-ai/openspec` и проверка `qodercli --version` через `QoderAI/qoder-action@v0` с пином `qodercli_version`) и job `propose`, собирающий контекст issue через `gh` и вызывающий агента с prompt `/opsx:propose …`, создающий ветку `openspec/<change>` и PR с `Closes #<issue>` и маркером `OpenSpec-Change: <change>`. Проверка: `actionlint .github/workflows/openspec-qoder.yml` без ошибок; grep подтверждает, что каждый шаг `uses: QoderAI/qoder-action` содержит `--model ${{ env.QODER_MODEL }}`, а `QODER_MODEL` по умолчанию `efficient`; `preflight` падает с явным сообщением при пустом секрете (проверить локальным `act`/manual dispatch).

## 2. Ветка команд обновления и реализации

- [x] 2.1 В том же воркфлоу добавить job `command` на `issue_comment`: парсить префикс `/qoder` из body, маршрутизировать `update` (prompt `/opsx:update <замечание>` + контекст найденного по `gh pr list --search` связанного PR, коммит в head-ветку) и `apply` (prompt `/opsx:apply` с телом issue и всеми комментариями, коммит в head-ветку); для не-`/qoder` комментариев и отсутствия связанного PR — early-exit с комментарием в issue. Проверка: таблица юнит-разбора (bash-функция парсинга префикса/подкоманды) на кейсах `/qoder update …`, `/qoder apply`, `обычный текст`, `/qoder unknown` даёт ожидаемые маршруты; `actionlint` чисто.

## 3. Ветка архивирования по мержу

- [x] 3.1 Добавить job `archive` на `pull_request: [closed]` с условием `github.event.pull_request.merged == true`: читать маркер `OpenSpec-Change:` из тела PR, чекаутить `main`, запускать агента с prompt `/opsx:archive <change>` (перенос в `openspec/changes/archive/<date>-<change>` + синк дельт в `openspec/specs/`), коммитить с `[skip ci]` и пушить в `main`; для PR без маркера — no-op. Проверка: `actionlint` чисто; на dry-run/`gh`-симуляции PR без маркера job не создаёт коммит, PR с маркером — формирует коммит, содержащий строку `[skip ci]`.

## 4. Инструкция по настройке и документация

- [x] 4.1 Написать `docs/openspec-github-actions.md`: установка GitHub App `qoderai` и проверка прав, создание секрета `QODER_PERSONAL_ACCESS_TOKEN`, создание лейбла `openspec:propose`, требования branch protection для прямого push архивагента в `main` (+ запасной вариант с archive-PR), как сменить тир модели (константа `QODER_MODEL`, по умолчанию `Efficient`), полный цикл на примерах (issue → лейбл → propose-PR → `/qoder update` → `/qoder apply` → мерж → автоархив), раздел про расход кредитов и owner-gate. Обновить `README.md` (секция GitHub Actions) ссылкой на док. Проверка: каждый шаг воспроизводим буквально из текста; `grep` подтверждает, что в доке упомянуты secret, label, branch protection и все четыре команды.

## 5. Цикл вопрос-ответ через комментарии issue

- [x] 5.1 Сделать уточняющие вопросы агента доступными через issue (по живому прогону выяснено: headless `-p` авто-отклоняет подтверждения, а аргумент slash-команды читается только со своей строки): во всех четырёх вызовах `QoderAI/qoder-action` добавить `--yolo` (в закреплённом qodercli 0.1.18 нет `--permission-mode`), аргументы `/opsx:*` разместить на первой строке prompt, встроить тело issue и все комментарии в промпт шагом `Build issue context`; при отсутствии артефактов/изменений извлекать финальное assistant-сообщение из `output_file` (stream-json, jq) и публиковать в issue комментарий «❓ Агенту нужен ответ хозяина» с подсказкой ответа; добавить маршрут `/qoder propose` (комментарий-команда перезапускает propose с учётом ответов, идемпотентный чекаут существующей ветки). Обновить дельт-спэк (новое требование), design (D7), README-комментарии воркфлоу и `docs/openspec-github-actions.md` (секция «Цикл вопрос-ответ»). Проверка: `actionlint` exit 0; `openspec validate --strict` проходит; grep подтверждает `--yolo` в каждом из 4 вызовов агента и наличие маршрута `propose` из `issue_comment`.

## Workflow follow-up

- Залить этот change обычным PR и смёрдить в `main` — после этого воркфлоу станет активен для последующих issues.
- Прогнать smoke-цикл на реальном репозитории (`kaufman-bot/kaufman-bot`) после настройки App/секрета/лейбла.
