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

Требования к тексту команды: `/qoder` и подкоманда — отдельные токены в **первой
непустой строке** комментария (`/qoder apply`, `/qoder update <замечание>`,
`/qoder propose <ответы>`). Ведущие пробелы, пустые строки перед командой и таб
вместо пробела допустимы; `/qoderapply` или команда внутри цитаты не сработают —
разбор идёт по токенам, а не подстрокой.

Связка issue ↔ change ↔ PR держится в самом PR: ветка `openspec/<change>`, а в теле
PR строки `Closes #<issue>`, `OpenSpec-Change: <change>` и `OpenSpec-Commit-Type: <тип>`.
По ним `update`/`apply` находят PR, а `archive` — имя чанжа.

## Тип итогового коммита

Заголовок squash-коммита в `main` совпадает с заголовком PR, поэтому тип Conventional Commits
ставится именно туда: агент заканчивает сообщение propose машиночитаемой строкой
`COMMIT-TYPE: <тип>` (`feat`, `fix`, `refactor`, `perf`, `docs`, `style`, `test`, `build`,
`ci`, `chore`, `revert`), а воркфлоу:

- берёт последнюю такую строку и первое слово значения — регистр, markdown-обёртка
  (`**COMMIT-TYPE:** fix`), бэктики и пояснение в скобках (`fix (исправление)`) не важны;
- сверяет со списком `COMMIT_TYPES` в env воркфлоу; всё вне списка (нет строки, выдуманный
  тип, мусор) уходит в `COMMIT_TYPE_FALLBACK: feat` — ответ LLM считается недокументированным
  вводом и в заголовок коммита в чистом виде не попадает;
- пишет тип в коммит ветки (`fix(openspec): propose <change> (issue #N)`), в заголовок PR
  (`fix: <заголовок issue>`) и в тело PR (`OpenSpec-Commit-Type: fix`);
- в `update`/`apply` читает тип из тела PR и переиспользует его (`fix(openspec): apply #N`),
  чтобы заголовок PR и история коммитов не разъехались по разным прогонам; PR, созданный
  вручную без маркера, получает `feat` и предупреждение в лог;
- вырезает служебную строку из текста ❓-вопроса — хозяин видит только вопрос.

Архивный коммит остаётся `chore(openspec): archive <change>`: это служебная запись репозитория,
а не изменение продукта. Список `COMMIT_TYPES` — типы из
[`.agents/skills/git-onboarding-commit/SKILL.md`](../.agents/skills/git-onboarding-commit/SKILL.md)
плюс `perf`, `build`, `revert` (полнота Conventional Commits). Если тип выбран неверно,
достаточно отредактировать заголовок PR до мержа — на squash-мерже именно он попадает в `main`.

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
   падает на каждом объекте — не извлекается ни одна строка). Здесь воркфлоу различает
   два исхода:
   - **настоящий вопрос** хозяина → комментарий «❓ **Агенту нужен ответ хозяина**» с текстом
     вопросов и инструкцией для ответа, прогон остаётся зелёным, PR не создаётся;
   - **потеря ввода** (вывод пуст либо это шаблонная фраза шага прояснения команды opsx —
     регулярка `LOST_INPUT_RE` в `env:` воркфлоу) → шаг падает с `::error::`, в issue уходит
     ⚠️-комментарий **без** просьбы ответить. Иначе прогон выглядел бы успешно, а в issue
     прилетел бы бесполезный вопрос, на который ответ ничего не меняет
     ([pitfalls.md#qodercli-slash-command-args-lost](pitfalls.md#qodercli-slash-command-args-lost)).
5. Хозяин отвечает в том же issue командой `/qoder propose <ответы>` (или
   `/qoder update` / `/qoder apply`) — маршрут перезапускается, и агент видит уже всю
   переписку, включая ответы. Отвечать лучше по существу вопроса (имя файла, ожидаемое
   содержимое, критерий приёмки): абстрактный ответ вроде «новый чанж» с высокой вероятностью
   приведёт к тому же вопросу.

То есть задавать задачу, читать вопросы и отвечать на них можно, не выходя из issue.

## Контракт промпта агента

Промпт каждого шага-агента строится по четырём правилам и одному обратному контракту —
всё это проверяется
[`tests/openspec-qoder/run-tests.sh`](../tests/openspec-qoder) (группа «промпты агента»):

1. **Первая непустая строка — не slash-команда.** На запиненном `qodercli 0.1.18` аргументы
   slash-команды до модели не доходят (а в `.md` команды нет плейсхолдеров `$ARGUMENTS`), поэтому
   `/opsx:propose <имя>` оставлял агента с голым телом команды и он уходил в шаблонный вопрос.
2. **Команда подключается по пути.** В теле есть явная директива: «сначала прочитай целиком
   `.qoder/commands/opsx/<cmd>.md`, затем выполни его шаги» — файл лежит в репозитории и
   дублируется в `$HOME/.qoder/` шагом `Provision Qoder commands`.
3. **Весь вход лежит в теле сообщения:** задача, имя чанжа (дословно), запреты (`git`/`gh pr`),
   контекст issue (тело + все комментарии) и объявление шага прояснения пройденным.
4. **Интерактивные шаги команды объявляются пройденными.** У агента в Actions нет собеседника, и
   на каждый диалоговый гейт он отвечает паузой и пустым рабочим деревом. Поэтому промпт
   закрывает их все явным текстом:
   - `update` → шаг `Confirm and apply`: комментарий хозяина в issue **уже** является
     подтверждением, правки пишутся в рабочее дерево сразу, их перечень — последнее сообщение;
   - `archive` → `Prompt user for confirmation to continue`: решением хозяина считается сам
     факт мержа PR;
   - `propose` → ветка `clarify material ambiguity` (контекст дан блоком «КОНТЕКСТ ISSUE»);
   - все четыре → ветка `Explicit OpenSpec request → ask how to proceed` про `openspec init`
     и `--store`: репозиторий инициализирован, `openspec/` в корне, store не используется.
     Заголовки гейтов закреплены tripwire-ассертами: суита проверяет, что названные в промпте
     шаги действительно есть в `.qoder/commands/opsx/*.md`. Перезагенерирует их `openspec` CLI и
     назовёт иначе — тест покраснеет и напомнит синхронизировать промпт.
5. **Обратный контракт ответа (propose).** Финальное сообщение агента заканчивается
   машиночитаемой строкой `COMMIT-TYPE: <тип>` — из неё берётся тип коммита и заголовка PR
   (см. «Тип итогового коммита»). Это единственные данные, которые агент возвращает воркфлоу
   кроме файлов и текста вопроса: строка вырезается из ❓-комментария, в артефактах OpenSpec не
   дублируется, а всё вне `COMMIT_TYPES` уходит в фолбэк `feat`.

Имя чанжа выводится из заголовка issue: транслитерация кириллицы (`translit()` в шаге
`Resolve change name`), затем kebab-case, обрезка до 60 символов, префикс `change-` если
получилось чисто числовое. «Создать в корне текстовый файл» → `sozdat-v-korne-tekstovyy-fayl`.
Фолбэк `issue-<N>` срабатывает только когда в заголовке нет ни транслитерируемых букв, ни цифр.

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

### 4. Право Actions создавать PR

Шаг `Open proposal PR` зовёт `gh pr create` под токеном `github-actions` (`secrets.GITHUB_TOKEN`).
Без разрешения политика репозитория отклоняет вызов, и прогон падает на шаге 9:

```
pull request create failed: GraphQL: GitHub Actions is not permitted to create or approve pull requests
```

**Settings → Actions → General → Workflow permissions** (репозиторий):

- переключатель — **Read and write permissions**;
- чекбокс — **Allow GitHub Actions to create and approve pull requests** → включить, внизу **Save**.

Если чекбокс задизейблен с пометкой, что настройка управляется организацией, сначала включите его
на уровне орги ([org Settings → Actions → General](https://github.com/organizations/kaufman-bot/settings/actions)),
затем вернитесь на страницу репозитория — организация только разрешает, на репозитории флаг
ставится отдельно. Проверить без UI:

```bash
gh api repos/kaufman-bot/kaufman-bot/actions/permissions/workflow \
  --jq .can_approve_pull_request_reviews   # должно быть true
```

### 5. Branch protection для `main` (нужен прямой push архива)

Маршрут `archive` пушит коммит напрямую в `main`. Если на `main` включён
branch protection (защитный rule):

- **Settings → Branches → `main`**: включите
  _«Allow specified actors to bypass required checks»_ либо
  _«Restrict who can push to matching branches»_ → разрешите push для приложения
  qoderai / для аккаунта-хозяина, иначе архивный push отклоняется.
- Запасной вариант без прямого push — открыть archive-PR вместо коммита в `main`
  (см. «Альтернатива: archive через PR» ниже).

### 6. Модель агента (по умолчанию Efficient)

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

1. **Заведите issue** с описанием задачи (заголовок станет именем чанжа: кириллица
   транслитерируется в kebab-case, см. «Контракт промпта агента»; если в заголовке нет ни букв,
   ни цифр — фолбэк `issue-<N>`).
2. **Навесьте лейбл** `openspec:propose` → вкладка Actions покажет прогон
   `OpenSpec Qoder Automation → Propose change from issue`. По завершении:
   - создан branch `openspec/<change>` и PR с артефактами `proposal.md`,
     `specs/**`, `design.md`, `tasks.md`;
   - PR называется `<тип>: <заголовок issue>` — тип агент выбрал по сути чанжа
     (`feat`, `fix`, `refactor`, …), именно этот заголовок после squash-мержа попадёт
     в `main` (см. «Тип итогового коммита»);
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
5. **Вслейте PR в `main`** → воркфлоу поймёт `pull_request: closed` + `merged=true`, проверит,
   что смёржил именно хозяин (`merged_by` через API — автор PR роли не играет: в штатном
   потоке это `github-actions[bot]` без прав), и запустит `Archive change on merge`:
   перенесёт `openspec/changes/<change>/` в
   `openspec/changes/archive/<date>-<change>/`, синхронизирует дельты в `openspec/specs/`
   и запушит коммит `chore(openspec): archive <change>` в `main`.
   Авто-мерж ботом не предусмотрен (решение хозяина): шага мержа в воркфлоу нет, и не стоит
   его добавлять с `GITHUB_TOKEN` — события от него не создают новых прогонов воркфлоу,
   архив не сработал бы вовсе; PAT-мерж из джобы убрал бы ревью перед вливанием.

## Управление и диагностика

- **Ручной smoke без кредитов**: Actions → `OpenSpec Qoder Automation` → _Run workflow_
  (mode `tooling`). Прогоняет только `preflight`, ставит `openspec`, печатает версии и
  `QODER_MODEL` — агент не вызывается. Полезно проверить установку токена/CLI.
- **Почему маршрут не выбрался**: смотрите вывод шага `Evaluate gate` в джобе `Preflight`
  — он печатает `route` и человекочитаемую `reason` (не-хозяин, нет лейбла, комментарий не
  `/qoder`, нет маркера в PR, пустой секрет).
- **`/qoder apply` без PR**: если к issue нет открытого связанного PR, задача оставит
  предупреждающий комментарий и ничего не меняет.
- **Что попадает в коммит `apply`/`update`**: всё рабочее дерево с учётом `.gitignore`
  (`git add -A -- . ':(exclude)opwork'`) — реализация часто лежит вне `openspec/`, например
  в корне репозитория. Содержимое сабмодуля `opwork` не коммитится: двигать gitlink
  автоматизации нельзя. Артефакты сборки (`node_modules`, `dist`, `test-results`) отсекает
  `.gitignore`.
- **❓ с телом `(empty content)` — это дефект прогона, а не вопрос**: так qodercli помечает
  пустое финальное сообщение. Воркфлоу вырезает эту заглушку (`EMPTY_ANSWER_RE`) и красит
  джоб как при пустом выводе; если вместе с ней агент выдал настоящий вопрос, публикуется
  он, а заглушка из его тела вырезается.
- **Рекурсия CI исключена структурой триггеров, а не `[skip ci]`**: у `openspec-qoder.yml`
  нет push-триггера, `ci.yml` слушает только push в `main`, `openspec-qoder-tests.yml` в CI
  не запускается вовсе (только `workflow_dispatch` — контур гоняется локально). Комментарий
  бота (`github-actions[bot]`, не OWNER и не админ репо) маршруты тоже не триггерит.
- **Маркер `[skip ci]` в коммитах запрещён (ни в ветке чанжа, ни в архивном)**: GitHub
  пропускает его по **любому** месту сообщения коммита, а squash-мерж собирает заголовки всех
  коммитов PR в тело merge-коммита. Итог — ни `pull_request: closed`, ни push-прогона `ci.yml`:
  слитый чанж остаётся неархивированным, а `main` — без проверки. Так вышло у PR #5
  (merge `8cf21a0`): 0 runs, 0 check-suites на коммите. Запрет касается **любых** коммитов,
  включая ручные, и любого вида упоминания: процитированный в бэктиках или объяснении маркер —
  та же строка для GitHub, и пайплайны этого пуша молча не создаются (коммит `93d3b0c3`:
  5 вхождений в теле, у `ci.yml` и «Workflow Tests» 0 runs). В сообщении пишите
  «skip-ci-маркер» словами, без скобок
  ([pitfalls.md#skip-ci-marker-in-own-commit-message](pitfalls.md#skip-ci-marker-in-own-commit-message)).

## Альтернатива: archive через PR (если нельзя пушить в `main`)

Если прямой push в `main` запрещён, в джобе `archive` замените шаги
`Commit archive to main` на создание ветки + PR:

```yaml
- run: |
    git checkout -b "openspec/archive-$CHANGE"
    git add -A openspec
    git commit -m "chore(openspec): archive $CHANGE"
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

## Проверка воркфлоу локально (bash-контур)

Живой прогон лейблом стоит кредитов и показывает только одну ветку кода, поэтому вся
bash-логика `.github/workflows/openspec-qoder.yml` покрывается локальным контуром
[`tests/openspec-qoder/`](../tests/openspec-qoder). Сеть, секреты и агент не используются:
`run:`-блоки вынимаются прямо из YAML (`extract-steps.sh`) и исполняются против двойников
`gh`/`npm`/`openspec` с локальным bare-репозиторием вместо `origin` и изолированным `HOME`.

```bash
bash tests/openspec-qoder/run-tests.sh                  # вся суита (301 проверка)
bash tests/openspec-qoder/run-tests.sh --filter propose # одна группа по подстроке
bash tests/openspec-qoder/mutation-check.sh             # тесты не вакуумные
```

Что проверяется:

- **поведение шагов**: маршрутизация `/qoder` по токенам, owner-gate и причины отказа,
  derivation `change` из заголовка issue (включая транслитерацию кириллицы), сборка контекста
  (тело + тред), извлечение вопросов из `output_file` (stream-json), красные исходы потери ввода,
  `commit`/`push`, комментарии в issue, маркер `OpenSpec-Change`, state-file `created=`/`change=`;
- **контракт промпта**: у каждого агент-шага первая непустая строка не начинается с `/`, в теле
  назван путь к файлу команды, а `LOST_INPUT_RE` сверяется с дословной фразой из
  `.qoder/commands/opsx/propose.md` (tripwire на переформулирование команды);
- **статика по реальной CLI** (`lint-gh-flags.sh`): каждый `gh …` в шагах использует флаги,
  которые есть в `gh <команда> --help`, и существующую подкоманду — именно так всплывает
  «`gh pr view --head`» (`--head` есть у `pr list`/`pr create`, у `pr view` ветка позиционная);
- **статика ссылок** (`lint-refs.sh`): `steps.<id>.outputs.<key>`, `needs.<job>.outputs.<key>`
  и `inputs.<name>` ссылаются на объявленный `id`/`outputs`/`input`, шаг-источник идёт
  раньше ссылки, а ключ действительно пишется в `$GITHUB_OUTPUT` (оба формата — `k=v` и
  `k<<DELIM`); `outputs` из `uses:`-экшенов не считаются ошибкой;
- **сам харнесс**: число `run:` в YAML равно числу извлечённых скриптов, каждый исполнен
  тестами, каждое `${{ }}` получает значение, двойники ведут себя как оригиналы
  (мок `gh` отвергает `pr view --head`, пустой `--jq` даёт пустую строку, `openspec`
  до установки отвечает 127);
- **мутационная проверка** (`mutation-check.sh`, только локально — в CI не гоняется): каждый
  ранее найденный дефект возвращается в воркфлоу по одному, и суита обязана на него упасть.
  Мутант, который суита не поймала, — это слепая зона (тот же класс «тихо зелёного», что и
  падающий без внимания `run`-скрипт).

Ограничения контура: `if:` и job-level `outputs:` не подставляются в песочницу (`if`
в тестах не вычисляется — его заменяет явный вызов шага, а корректность ссылок в `if:`
покрывает `lint-refs.sh`); промпты агента и `uses: QoderAI/qoder-action` не исполняются
вовсе — вместо лога агента подставляется stream-json-фикстура.

По умолчанию контур в CI не запускается: решено гонять его только локально —
[`openspec-qoder-tests.yml`](../.github/workflows/openspec-qoder-tests.yml) остаётся в Actions
лишь как ручной запуск (`workflow_dispatch`: суита + статика + `actionlint`; мутационная
проверка — только локально, чтобы не тратить время CI). Битый `run:`-блок ловится локальным
прогоном до мержа; `ci.yml` на PR не запускается, а живой прогон после мержа тратит кредиты.

Тот же харнесс переиспользуется ещё двумя контурами: [`tests/e2e-prod/`](../tests/e2e-prod)
для `.github/workflows/e2e-prod.yml` (двойники `curl`/`sleep`/`ss`/`npm`/`npx`/`docker` плюс
локальный git-remote вместо второго `actions/checkout`) и
[`tests/ops-scripts/`](../tests/ops-scripts) для `start-*.sh`/`stop-*.sh`,
`scripts/docker-health.sh` и `.husky/pre-commit`. В них шаг исполняется теми же флагами, что
и раннер (`bash -e -o pipefail`), в каталоге `working-directory` шага и под `STEP_TIMEOUT`, —
иначе суита остаётся зелёной, проверяя не тот код
(см. [`pitfalls.md#bash-test-harness-false-green`](pitfalls.md#bash-test-harness-false-green)).
Оба контура гоняются джобами `ops-scripts` и `e2e-prod-workflow` в `ci.yml`.

## Известные ограничения (проверить на smoke)

- **Проектный `.mcp.json`**: в репозитории объявлены MCP-серверы (postgres/docker/minio/playwright).
  В headless-режиме CI они не должны подниматься (qoder-action включает свой `qoder-github`
  MCP), но на первом smoke-прогоне убедитесь, что агент не пытается их стартовать и не падает.
  При необходимости — временно перемещайте `.mcp.json` шагом перед запуском агента.
- **Права на push**: ветка/PR/коммиты делаются от `github-actions[bot]` через
  `secrets.GITHUB_TOKEN` (`contents`/`pull-requests`/`issues: write`). Это нормально:
  гейт по хозяину относится к тому, кто _инициировал_ событие, а не к автору коммита.
- **Вопрос вместо PR — штатный исход, но не любой**: внутри `opsx:propose` есть ветка
  `clarify material ambiguity`, и модель может уйти в вопрос даже при данном контексте.
  Тогда прогон завершится `success` без PR, а в issue появится комментарий «❓» с текстом
  вопроса. Дальше — обычный цикл: дополните тело issue или ответьте `/qoder propose <ответы>`.
  Красным флагом считаются два других исхода: «⚠️ **Агент не получил ввод задачи**» (ответ
  шаблоном шага 1 — см. [pitfalls](pitfalls.md#qodercli-slash-command-args-lost)) и
  «⚠️ **Агент не создал артефакты и не задал вопросов**» (пустой `output_file` — значит
  вычитание текста не сработало, смотрите лог шага агента).
- **`actionlint`**: воркфлоу проверен `rhysd/actionlint` (через docker) — чисто, exit 0
  (включая shellcheck-вложенные скрипты). Перепроверяйте после правок:
  `docker run --rm -v "$PWD":/work:ro -w /work rhysd/actionlint:1.7.12`.
  `actionlint` ловит синтаксис и невалидные выражения, но не содержание bash-логики —
  для этого нужен [локальный контур](#проверка-воркфлоу-локально-bash-контур).

## Related

- Скилл-источник команд: [`.qoder/commands/opsx/`](../.qoder/commands/opsx)
- Скиллы агента: [`.agents/skills/`](../.agents/skills)
- Существующие CI: [`ci.yml`](../.github/workflows/ci.yml), [`e2e-prod.yml`](../.github/workflows/e2e-prod.yml)
- Контур проверки этого воркфлоу: [`openspec-qoder-tests.yml`](../.github/workflows/openspec-qoder-tests.yml), [`tests/openspec-qoder/`](../tests/openspec-qoder)
- План изменения: [`openspec/changes/add-github-actions-coder-openspec/`](../openspec/changes/add-github-actions-coder-openspec)
