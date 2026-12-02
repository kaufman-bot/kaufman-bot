# OpenSpec-цикл через GitHub Actions + Qoder

Воркфлоу [`openspec-qoder.yml`](../.github/workflows/openspec-qoder.yml) переносит
полный цикл OpenSpec (`propose → update/apply → archive`) из IDE в GitHub: управление
идёт через issues и комментарии, а Qoder-агент генерит артефакты и код в отдельном PR.

> Это DevOps-обвязка поверх существующего OpenSpec (`.qoder/commands/opsx/*`,
> `.agents/skills/openspec-*`, CLI `@fission-ai/openspec`). Продуктовое поведение
> приложения она не меняет.

## Модель событий

| Действие хозяина                          | Событие GitHub           | Маршрут (`route`) | Что делает агент                       |
| ----------------------------------------- | ------------------------ | ----------------- | -------------------------------------- |
| Навесил лейбл `openspec:propose` на issue | `issues: labeled`        | `propose`         | `/opsx:propose` → чанж + новый PR      |
| Комментарий `/qoder propose <ответы>`     | `issue_comment: created` | `propose`         | перезапуск пропозала с ответами        |
| Комментарий `/qoder update <замечание>`   | `issue_comment: created` | `update`          | `/opsx:update` → правит артефакты в PR |
| Комментарий `/qoder apply`                | `issue_comment: created` | `apply`           | `/opsx:apply` → реализация задач в PR  |
| Смёржил связанный PR в `main`             | `pull_request: closed`   | `archive`         | `/opsx:archive` → архив в `main`       |

Все маршруты гейтятся джобом `preflight`: задача запускается **только** если событие
создал хозяин репозитория (`author_association == 'OWNER'` **или** роль `admin` на
репозиторий — для репо в организации даже у фактического владельца стоит `MEMBER`/`CONTRIBUTOR`,
поэтому добавлена проверка роли через API) и задан секрет
`QODER_PERSONAL_ACCESS_TOKEN`. Чужие события и обычные комментарии (без префикса
`/qoder`) дают `route=''` → агент не вызывается, кредиты не тратятся.

Связка issue ↔ change ↔ PR держится в самом PR: ветка `openspec/<change>`, а в теле
PR строки `Closes #<issue>` и `OpenSpec-Change: <change>`. По ним `update`/`apply`
находят PR, а `archive` — имя чанжа.

## Цикл вопрос-ответ через issue

Headless-режим qodercli (`-p`) не может задавать вопросы интерактивно — всё, что требует
подтверждения, там автоматически отклоняется. Поэтому:

1. Каждый вызов агента идёт с флагом `--yolo` (обход подтверждений: запись файлов,
   `openspec` CLI). Закреплённый `qodercli 0.1.18` не имеет `--permission-mode`, но
   `--yolo` поддерживает; запрет `git`/`gh pr` команд обеспечивается промптом.
   Кроме того, промпт объявляет шаг `clarify material ambiguity` (первый шаг `opsx:propose`)
   уже выполненным: при данном контексте агент обязан создать артефакты, а не спросить —
   на живой прогоне нейтральная просьба «без уточняющих вопросов» не работала.
2. Перед каждым вызовом агента шаг `Provision Qoder commands` копирует `.qoder/commands`
   и `.qoder/skills` репозитория в `$HOME/.qoder/`. qodercli подхватывает проекные команды
   и из рабочей директории, но в headless-режиме это единственная детерминированная
   гарантия: без неё прогон может молча деградировать до болтовни, уже с расходом кредитов.
   Встроенным командам экшена шаг не мешает: его rsync в `$HOME/.qoder` выполняется позже,
   внутри шага агента и без `--delete`.
3. Тело issue и все комментарии встраиваются в промпт агента напрямую — ему не нужно
   читать GitHub сам.
4. Если агент не создал артефакты (или не внёс изменений), воркфлоу извлекает тексты
   ассистента из `output_file` — поток JSON-строк вычитается фильтром
   `jq -Rr 'fromjson? | select(.type=="assistant" and .subtype=="message") | …'`
   (флаг `-R` обязателен: без него jq сам парсит вход в объекты, и `fromjson?`
   падает на каждом объекте — не извлекается ни одна строка). В issue публикуется комментарий
   «❓ **Агенту нужен ответ хозяина**» с текстом вопросов и инструкцией для ответа.
5. Хозяин отвечает в том же issue командой `/qoder propose <ответы>` (или
   `/qoder update` / `/qoder apply`) — маршрут перезапускается, и агент видит уже всю
   переписку, включая ответы.

То есть задавать задачу, читать вопросы и отвечать на них можно, не выходя из issue.

## Разовая настройка

### 1. GitHub App `qoderai` + Qoder Personal Access Token

1. Откройте [Qoder Integrations](https://qoder.com) → свяжите аккаунт Qoder с GitHub и
   установите приложение **qoderai** на целевой репозиторий (`kaufman-bot/kaufman-bot`).
2. Сгенерируйте **Qoder Personal Access Token**.
3. Если qoderai ставился раньше, проверьте [список установок](https://github.com/settings/installations)
   на запрос повышенных прав (нужны `Contents`, `Issues`, `Pull requests` на запись) и
   выдайте их.

### 2. Секрет репозитория

Repository **Settings → Secrets and variables → Actions → New repository secret**:

| Имя                           | Значение                        |
| ----------------------------- | ------------------------------- |
| `QODER_PERSONAL_ACCESS_TOKEN` | ваш Qoder Personal Access Token |

Без него `preflight` срывает маршрут (`route=''`) с причиной
`secret QODER_PERSONAL_ACCESS_TOKEN is empty` — агент не запустится.

### 3. Лейбл `openspec:propose`

Создайте лейбл в репозитории (Issues → Labels → New label) с точным именем
`openspec:propose`. Им хозяин помечает issue, с которого начать пропозал.

### 4. Branch protection для `main` (нужен прямой push архива)

Маршрут `archive` пушит коммит `[skip ci]` напрямую в `main`. Если на `main` включён
branch protection (защитный rule):

- **Settings → Branches → `main`**: включите
  _«Allow specified actors to bypass required checks»_ либо
  _«Restrict who can push to matching branches»_ → разрешите push для приложения
  qoderai / для аккаунта-хозяина, иначе архивный push отклоняется.
- Запасной вариант без прямого push — открыть archive-PR вместо коммита в `main`
  (см. «Альтернатива: archive через PR» ниже).

### 5. Модель агента (по умолчанию Efficient)

Модель фиксируется одной переменной в воркфлоу:

```yaml
env:
  QODER_MODEL: ${{ github.event.inputs.model || 'efficient' }}
```

Каждый вызов `QoderAI/qoder-action` передаёт её как `flags: '--model ${{ env.QODER_MODEL }} --yolo'`.
Тир `Efficient` выбран как default (~0.3x кредитов). Чтобы сменить — правьте `QODER_MODEL`
в одном месте; допустимые тиры: `efficient`, `auto`, `performance`, `ultimate`. При ручном
запуске (`workflow_dispatch`) тир можно переопределить в форме.

## Полный цикл на примере

1. **Заведите issue** с описанием задачи (заголовок станет именем чанжа — латиницей в
   kebab-case, иначе фолбэк `issue-<N>`).
2. **Навесьте лейбл** `openspec:propose` → вкладка Actions покажет прогон
   `OpenSpec Qoder Automation → Propose change from issue`. По завершении:
   - создан branch `openspec/<change>` и PR с артефактами `proposal.md`,
     `specs/**`, `design.md`, `tasks.md`;
   - в issue появится комментарий-отчёт со ссылкой на PR;
   - либо, если агенту не хватает данных, — комментарий «❓ Агенту нужен ответ» с
     вопросами; ответьте `/qoder propose <ответы>` (см. «Цикл вопрос-ответ»).
3. **Правьте артефакты**: в комментарии issue напишите
   `/qoder update добавить сценарий отмены по таймауту` → агент обновит спеки/дизайн/таски
   и закоммитит в head-ветку того же PR.
4. **Генерите реализацию**: в любой момент напишите
   `/qoder apply` → агент выполнит задачи чанжа (учитывая тело issue и все комментарии)
   и закоммитит код в PR. Здесь применяются проектные skills (`prisma-migrations-only`,
   `controller-dto-swagger`, `e2e-fixture-hygiene` и т.д.).
5. **Вслейте PR в `main`** → воркфлоу поймёт `pull_request: closed` + `merged=true` и
   запустит `Archive change on merge`: перенесёт `openspec/changes/<change>/` в
   `openspec/changes/archive/<date>-<change>/`, синхронизирует дельты в `openspec/specs/`
   и запушит коммит `chore(openspec): archive <change> [skip ci]` в `main`.

## Управление и диагностика

- **Ручной smoke без кредитов**: Actions → `OpenSpec Qoder Automation` → _Run workflow_
  (mode `tooling`). Прогоняет только `preflight`, ставит `openspec`, печатает версии и
  `QODER_MODEL` — агент не вызывается. Полезно проверить установку токена/CLI.
- **Почему маршрут не выбрался**: смотрите вывод шага `Evaluate gate` в джобе `Preflight`
  — он печатает `route` и человекочитаемую `reason` (не-хозяин, нет лейбла, комментарий не
  `/qoder`, нет маркера в PR, пустой секрет).
- **`/qoder apply` без PR**: если к issue нет открытого связанного PR, задача оставит
  предупреждающий комментарий и ничего не менять.
- **Рекурсия CI исключена**: коммиты несут `[skip ci]`; комментарии бота
  (`github-actions[bot]`, не OWNER и не админ репо) не триггерят маршруты.

## Альтернатива: archive через PR (если нельзя пушить в `main`)

Если прямой push в `main` запрещён, в джобе `archive` замените шаги
`Commit archive to main` на создание ветки + PR:

```yaml
- run: |
    git checkout -b "openspec/archive-$CHANGE"
    git add -A openspec
    git commit -m "chore(openspec): archive $CHANGE [skip ci]"
    git push origin "openspec/archive-$CHANGE"
- uses: actions/github-script@v7 # gh pr create --base main ...
```

Тогда архив попадёт в `main` после второго мержа (сам archive-PR помечен
`OpenSpec-Change`, поэтому повторный `pull_request: closed` не должен его архивировать
во второй раз — `preflight` не найдёт незаархивированный чанж и оставит no-op).

## Про кредиты

Каждый вызов агента тратит Qoder-кредиты. Экономия заложена в:

- гейте по хозяину (`OWNER` или админ репо) и явном префиксе `/qoder` — ложные запуски исключены;
- выборе `--model efficient` (~0.3x) по умолчанию;
- отдельной `concurrency`-группе на issue/PR (без параллельных прогонов одного треда).

При желании можно добавить лимит по размеру диффа (как в recipes `qoder-action`) —
сейчас не реализовано.

## Известные ограничения (проверить на smoke)

- **Проектный `.mcp.json`**: в репозитории объявлены MCP-серверы (postgres/docker/minio/playwright).
  В headless-режиме CI они не должны подниматься (qoder-action включает свой `qoder-github`
  MCP), но на первом smoke-прогоне убедитесь, что агент не пытается их стартовать и не падает.
  При необходимости — временно перемещайте `.mcp.json` шагом перед запуском агента.
- **Права на push**: ветка/PR/коммиты делаются от `github-actions[bot]` через
  `secrets.GITHUB_TOKEN` (`contents`/`pull-requests`/`issues: write`). Это нормально:
  гейт по хозяину относится к тому, кто _инициировал_ событие, а не к автору коммита.
- **Вопрос вместо PR — это штатный исход, а не ошибка**: внутри `opsx:propose` есть ветка
  `clarify material ambiguity`, и модель может уйти в вопрос даже при данном контексте.
  Тогда прогон завершится `success` без PR, а в issue появится комментарий «❓» с текстом
  вопроса. Дальше — обычный цикл: дополните тело issue или ответьте `/qoder propose <ответы>`.
  Подозрение на сбой только если комментарий «❓» содержит заглушку «агент не создал артефакты
  и не задал вопросов» — значит `output_file` не вычитался, смотрите лог шага агента.
- **`actionlint`**: воркфлоу проверен `rhysd/actionlint` (через docker) — чисто, exit 0
  (включая shellcheck-вложенные скрипты). Перепроверяйте после правок:
  `docker run --rm -v "$PWD":/work:ro -w /work rhysd/actionlint:latest`.

## Related

- Скилл-источник команд: [`.qoder/commands/opsx/`](../.qoder/commands/opsx)
- Скиллы агента: [`.agents/skills/`](../.agents/skills)
- Существующие CI: [`ci.yml`](../.github/workflows/ci.yml), [`e2e-prod.yml`](../.github/workflows/e2e-prod.yml)
- План изменения: [`openspec/changes/add-github-actions-coder-openspec/`](../openspec/changes/add-github-actions-coder-openspec)
