#!/usr/bin/env bash
# Тесты bash-логики .github/workflows/openspec-qoder.yml.
#
# Харнесс вытаскивает run:-блоки прямо из YAML (extract-steps.sh) и исполняет их
# в песочнице: локальный git-remote вместо origin, HOME-песочница, двойники gh/npm
# (mocks/bin). Сеть и кредиты не тратятся: агент не вызывается, вместо его лога
# подставляется stream-json-фикстура.
#
#   usage: tests/openspec-qoder/run-tests.sh [--filter <подстрока группы>] [--keep]
#
# Покрывается всё, что шаг делает в shell: маршрутизация /qoder, owner-gate,
# derivation change-имени, сборка контекста issue, извлечение вопросов из stream-json,
# commit/push, публикация комментариев, маркер OpenSpec-Change, а также статическая
# проверка флагов gh по реальной справке CLI.
set -uo pipefail

FILTER=''
KEEP=0
while [ $# -gt 0 ]; do
  case "$1" in
    --filter) FILTER="${2-}"; shift 2 ;;
    --keep) KEEP=1; shift ;;
    -h|--help) sed -n '2,14p' "$0"; exit 0 ;;
    *) echo "неизвестный аргумент: $1" >&2; exit 2 ;;
  esac
done

# реальные бинарники фиксируем до подмены PATH двойниками
REAL_GH="$(command -v gh || true)"
REAL_GIT="$(command -v git || true)"
REAL_JQ="$(command -v jq || true)"
for t in git jq awk sed; do command -v "$t" > /dev/null || { echo "нужен $t в PATH" >&2; exit 2; }; done

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# реальный HOME пригодится после песочниц: gh отказывается читать --help, если HOME
# указывает в удалённый каталог, и линтер молча решит, что подкоманды не существует
REAL_HOME="$HOME"
BASE_TMP="${TMPDIR:-$ROOT/tmp}"
mkdir -p "$BASE_TMP"
RUN_TMP="$(mktemp -d "$BASE_TMP/oqrun.XXXXXX")"
export WORK_DIR="$RUN_TMP/steps" TMPDIR="$RUN_TMP"
export CTX_DIR="$RUN_TMP/ctx" SET_EXPRS="$RUN_TMP/set-exprs.txt"
mkdir -p "$WORK_DIR" "$CTX_DIR"
: > "$SET_EXPRS"; : > "$WORK_DIR/covered.txt"

cleanup() {
  if [ "$KEEP" = 1 ]; then echo "песочница сохранена: $RUN_TMP"; else rm -rf "$RUN_TMP"; fi
}
trap cleanup EXIT
bash "$ROOT/tests/openspec-qoder/extract-steps.sh" "${WF_FILE:-$ROOT/.github/workflows/openspec-qoder.yml}" "$WORK_DIR" \
  || { echo "экстрактор упал" >&2; exit 2; }
# shellcheck source=lib.sh
. "$ROOT/tests/openspec-qoder/lib.sh"

# справочники флагов gh — один раз, до появления двойников в PATH
build_gh_flag_lists() {
  [ -n "$REAL_GH" ] || { echo "gh не найден: проверка флагов будет пропущена" >&2; return 0; }
  local pair key sub
  for pair in "api:api" "pr_list:pr list" "pr_view:pr view" "pr_create:pr create"; do
    key="${pair%%:*}"; sub="${pair#*:}"
    "$REAL_GH" $sub --help 2>/dev/null | grep -oE -- '--[a-z][a-z0-9-]*' | sort -u > "$WORK_DIR/flags_$key.txt"
  done
}
build_gh_flag_lists

group() { GROUP="$1"; [ -z "$FILTER" ] || case "$GROUP" in *"$FILTER"*) : ;; *) return 1 ;; esac; hdr "$GROUP"; return 0; }

setctx() {
  local kv
  while [ $# -gt 0 ]; do
    kv="$1"
    case "$kv" in *=*) ctxset "${kv%%=*}" "${kv#*=}" ;; esac
    shift
  done
}

wf_defaults() {
  ctx_reset
  setctx \
    github.repository=kaufman-bot/kaufman-bot \
    github.event.action=labeled \
    secrets.GITHUB_TOKEN=ghs_test \
    secrets.QODER_PERSONAL_ACCESS_TOKEN=qpat_test \
    github.event.repository.default_branch=main \
    github.event.issue.number=3 \
    env.QODERCLI_VERSION=0.1.18 \
    env.QODER_MODEL=efficient \
    "github.event.inputs.model || 'efficient'"=efficient
}

# ── 1. маршрутизация и owner-gate (preflight / Evaluate gate) ─────────────────
if group "preflight: маршрутизация и owner-gate"; then
  new_sandbox; wf_defaults

  wf_defaults; setctx github.event_name=issues github.event.issue.author_association=OWNER \
    github.event.label.name=openspec:propose
  run_step preflight "Evaluate gate"
  assert_out "лейбл хозяина → route=propose" route propose

  wf_defaults; setctx github.event_name=issues github.event.issue.author_association=MEMBER \
    github.event.issue.user.login=owner github.event.label.name=openspec:propose
  run_step preflight "Evaluate gate"
  assert_out "MEMBER + роль admin в репо → propose (в организации у владельца не OWNER-ассоциация)" route propose

  wf_defaults; setctx github.event_name=issues github.event.issue.author_association=CONTRIBUTOR \
    github.event.issue.user.login=stranger github.event.label.name=openspec:propose
  set_role 404
  run_step preflight "Evaluate gate"
  assert_out "чужой лейбл без прав → пусто" route ''

  wf_defaults; setctx github.event_name=issues github.event.issue.author_association=OWNER \
    github.event.label.name=bug
  run_step preflight "Evaluate gate"
  assert_out "не тот лейбл → пусто" route ''

  wf_defaults; setctx github.event_name=issue_comment github.event.comment.author_association=OWNER \
    github.event.comment.user.login=owner "github.event.comment.body=/qoder propose новый чанж"
  ctxset 'github.event.issue.pull_request != null' false
  run_step preflight "Evaluate gate"
  assert_out "/qoder propose из комментария → propose (регрессия по case-паттерну с '+')" route propose

  for pair in "update:/qoder update поправь spec" "apply:/qoder apply"; do
    sub="${pair%%:*}"; body="${pair#*:}"
    wf_defaults; setctx github.event_name=issue_comment github.event.comment.author_association=OWNER \
      github.event.comment.user.login=owner
    ctxset 'github.event.issue.pull_request != null' false
    setctx "github.event.comment.body=$body"
    run_step preflight "Evaluate gate"
    assert_out "команда /qoder $sub" route "$sub"
  done

  wf_defaults; setctx github.event_name=issue_comment github.event.comment.author_association=OWNER \
    github.event.comment.user.login=owner
  ctxset 'github.event.issue.pull_request != null' false
  ctxset github.event.comment.body "$(printf '\n\n   /qoder\tapply ещё раз')"
  run_step preflight "Evaluate gate"
  assert_out "пустые строки/табы перед командой не ломают разбор" route apply

  wf_defaults; setctx github.event_name=issue_comment github.event.comment.author_association=OWNER \
    github.event.comment.user.login=owner "github.event.comment.body=/qoder"
  ctxset 'github.event.issue.pull_request != null' false
  run_step preflight "Evaluate gate"
  assert_out "/qoder без подкоманды → пусто" route ''

  wf_defaults; setctx github.event_name=issue_comment github.event.comment.author_association=OWNER \
    github.event.comment.user.login=owner "github.event.comment.body=/coder apply"
  ctxset 'github.event.issue.pull_request != null' false
  run_step preflight "Evaluate gate"
  assert_out "опечатка /coder → пусто" route ''

  wf_defaults; setctx github.event_name=issue_comment github.event.comment.author_association=MEMBER \
    github.event.comment.user.login=guest "github.event.comment.body=/qoder apply"
  ctxset 'github.event.issue.pull_request != null' false
  set_role 404
  run_step preflight "Evaluate gate"
  assert_out "не-хозяин с /qoder → пусто (кредиты не тратятся)" route ''

  wf_defaults; setctx github.event_name=issue_comment github.event.comment.author_association=OWNER \
    github.event.comment.user.login=owner "github.event.comment.body=/qoder apply"
  ctxset 'github.event.issue.pull_request != null' true
  run_step preflight "Evaluate gate"
  assert_out "команда в комментарии на PR → пусто" route ''

  # Гейт архива смотрит на merged_by, а не на автора PR: в штатном потоке PR
  # создаёт github-actions[bot] (assoc=CONTRIBUTOR, permission=none), и проверка
  # автора отбивала архив на живом мерже хозяином (PR #7).
  # Роль merged_by берётся через API (author_association у merged_by нет),
  # поэтому фиксация role.txt обязательна: выше в группе роль могла стать 404.
  set_role admin
  wf_defaults; setctx github.event_name=pull_request github.event.pull_request.merged=true \
    github.event.pull_request.merged_by.login=EndyKaufman \
    "github.event.pull_request.body=Closes #3
OpenSpec-Change: issue-3"
  run_step preflight "Evaluate gate"
  assert_out "смёрженный хозяином PR с маркером → archive" route archive

  wf_defaults; setctx github.event_name=pull_request github.event.pull_request.merged=true \
    github.event.pull_request.merged_by.login=EndyKaufman \
    "github.event.pull_request.body=Closes #3 OpenSpec-Change:issue-3"
  run_step preflight "Evaluate gate"
  assert_out "маркер без пробела после двоеточия тоже архивирует" route archive

  wf_defaults; setctx github.event_name=pull_request github.event.pull_request.merged=true \
    github.event.pull_request.merged_by.login=guest \
    "github.event.pull_request.body=OpenSpec-Change: issue-3"
  set_role write
  run_step preflight "Evaluate gate"
  assert_out "смёржил не хозяин → пусто" route ''
  assert_contains "в reason попал merged_by" "merged_by='guest'" "$(out reason)"

  set_role admin
  wf_defaults; setctx github.event_name=pull_request github.event.pull_request.merged=true \
    github.event.pull_request.merged_by.login=EndyKaufman \
    "github.event.pull_request.body=обычное описание без маркера"
  run_step preflight "Evaluate gate"
  assert_out "PR без маркера → пусто" route ''

  wf_defaults; setctx github.event_name=pull_request github.event.pull_request.merged=false \
    "github.event.pull_request.body=OpenSpec-Change: issue-3"
  run_step preflight "Evaluate gate"
  assert_out "закрытый без мержа PR → пусто" route ''

  wf_defaults; setctx github.event_name=workflow_dispatch github.event.inputs.mode=tooling \
    "github.event.inputs.model || 'efficient'"=tooling
  run_step preflight "Evaluate gate"
  assert_out "workflow_dispatch не выбирает маршрут" route ''
  assert_contains "в reason попал режим" "tooling" "$(out reason)"

  wf_defaults; setctx github.event_name=issues github.event.issue.author_association=OWNER \
    github.event.label.name=openspec:propose secrets.QODER_PERSONAL_ACCESS_TOKEN=
  run_step preflight "Evaluate gate"
  assert_out "пустой секрет снимает маршрут" route ''
  assert_contains "и объясняет причину" "QODER_PERSONAL_ACCESS_TOKEN" "$(out reason)"

  # set -euo pipefail не должен ронять шаг, когда gh api за ролью падает
  wf_defaults; setctx github.event_name=issue_comment github.event.comment.author_association=MEMBER \
    github.event.comment.user.login=ghost "github.event.comment.body=/qoder update x"
  ctxset 'github.event.issue.pull_request != null' false
  rm -f "$MOCK_STATE/role.txt"
  run_step preflight "Evaluate gate"
  assert_rc "нет фикстуры роли → gh api падает, шаг жив" 0 "$STEP_RC"
  assert_out "и маршрут пуст" route ''
  kill_sandbox
fi

# ── 2. smoke-проверка тулинга ────────────────────────────────────────────────
if group "preflight: tooling smoke"; then
  new_sandbox; wf_defaults; setctx github.event_name=workflow_dispatch
  run_step preflight "Tooling smoke steps"
  assert_rc "шаг тулинга зелёный" 0 "$STEP_RC"
  assert_contains "модель проброшена из env" "QODER_MODEL=efficient" "$STEP_OUT"
  assert_call "openspec ставится pinned-версией" "npm i -g @fission-ai/openspec@1.16.0"
  assert_call "и проверяется" "openspec --version"
  kill_sandbox
fi

# ── 3. доставка команд агенту ────────────────────────────────────────────────
if group "Provision Qoder commands"; then
  # archive-джоба перешла на прямой openspec CLI (5.21) и команды не доставляет.
  for job in propose command; do
    new_sandbox; wf_defaults
    run_step "$job" "Provision Qoder commands"
    assert_rc "$job: копирование прошло" 0 "$STEP_RC"
    assert_path_exists "$job: команды opsx легли в HOME" "$HOME/.qoder/commands/opsx/propose.md"
    assert_path_exists "$job: скиллы легли в HOME" "$HOME/.qoder/skills/demo/SKILL.md"

    rm -rf "$REPO_DIR/.qoder" "$HOME/.qoder"
    run_step "$job" "Provision Qoder commands"
    assert_ne "$job: без .qoder в репо шаг падает, а не молча пропускает" 0 "$STEP_RC"
    kill_sandbox
  done
fi

# ── 4. propose: имя чанжа из заголовка issue ─────────────────────────────────
if group "propose: Resolve change name"; then
  new_sandbox; wf_defaults; setctx github.event_name=issues
  for t in "Создать в корне текстовый файл|sozdat-v-korne-tekstovyy-fayl" \
           "Щука ёж и шланг|shchuka-ezh-i-shlang" \
           "Объект «Точка» 7|obekt-tochka-7" \
           "Массовый спам-тест v2|massovyy-spam-test-v2" \
           "Add Rate Limiting!|add-rate-limiting" \
           "--- ??? !!!|issue-3" \
           "12345|change-12345" \
           "Fix #42: Telegram /v1 API|fix-42-telegram-v1-api" \
           "trailing dash ---|trailing-dash" \
           "very long title that goes past sixty characters limit for sure aaaaaaaaaaaaaaaaaaaaaaaa|very-long-title-that-goes-past" ; do
    title="${t%|*}"; want="${t#*|}"
    set_issue "$(jq -n --arg s "$title" '{number:3, title:$s, body:"x"}')"
    run_step propose "Resolve change name"
    got="$(out change)"
    assert_contains "заголовок «$title» → $want" "$want" "$got"
    assert_rc "  rc=0" 0 "$STEP_RC"
    if [ "${#got}" -gt 60 ]; then case_fail "  длина ≤ 60" "change=$got (${#got})"; fi
  done

  # регресс живого прогона issue #4: кириллический заголовок дал пустой slug → чанж
  # назывался issue-4. Транслитерация обязана давать осмысленное имя.
  set_issue "$(jq -n '{number:4, title:"Создать в корне текстовый файл", body:"x"}')"
  run_step propose "Resolve change name"
  assert_eq "кириллица транслитерируется, а не откатывается в issue-4" \
    "sozdat-v-korne-tekstovyy-fayl" "$(out change)"

  # заголовок с переносом строки и кавычками не должен ломать jq/echo
  set_issue "$(jq -n '{number:3, title:"Make `notes.txt` — v2 plan\n(second line)", body:"y"}')"
  run_step propose "Resolve change name"
  assert_contains "спецсимволы заголовка обезврежены" "make-notes-txt" "$(out change)"
  # Точная проверка: без tr '\n\r\t' вторая строка заголовка «выпадает» из output
  # (строка без k= не парсится), поэтому assert_contains по «Make» дефект не ловил.
  assert_eq "title схлопнут в одну строку" 'Make `notes.txt` — v2 plan (second line)' "$(out title)"
  assert_eq "в GITHUB_OUTPUT нет осколков заголовка" "2" "$(wc -l < "$LAST_OUTFILE")"

  set_issue "$(jq -n '{number:3, title:"A\n\nB  spacing", body:"y"}')"
  run_step propose "Resolve change name"
  assert_eq "двойные пробелы из переносов схлопнуты" "A B spacing" "$(out title)"
  kill_sandbox
fi

# ── 5. propose: контекст issue ───────────────────────────────────────────────
if group "propose: Build issue context"; then
  new_sandbox; wf_defaults; setctx github.event_name=issues
  set_comments "$(jq -n '[{user:{login:"owner"},created_at:"2026-12-02T07:00:00Z",body:"первый ответ"},{user:{login:"bot"},created_at:"2026-12-02T07:01:00Z",body:"вопрос агенту"}]')"
  run_step propose "Build issue context"
  assert_rc "контекст собран" 0 "$STEP_RC"
  assert_contains "тело issue внутри" "## Тело issue:" "$(out context)"
  assert_contains "комментарии внутри" "первый ответ" "$(out context)"
  assert_contains "и тред с авторами" "— owner (2026-12-02T07:00:00Z)" "$(out context)"

  set_issue '{"number":3,"title":"t","body":null}'
  run_step propose "Build issue context"
  assert_rc "issue без тела не роняет шаг" 0 "$STEP_RC"
  kill_sandbox
fi

# Ветка с закоммиченными артефактами в origin так, чтобы локальный клон о ней не знал:
# ровно то состояние, в которое попадает шаг после actions/checkout (fetch-depth: 1,
# только default-ветка). Пуш из REPO_DIR без удаления refs/remotes этот кейс не ловит.
seed_branch_with_artifacts() { # <change> [содержимое proposal.md]
  local br="openspec/$1"
  git -C "$REPO_DIR" checkout -qB "$br" main
  mkdir -p "$REPO_DIR/openspec/changes/$1"
  printf '%s\n' "${2:-# proposal}" > "$REPO_DIR/openspec/changes/$1/proposal.md"
  git -C "$REPO_DIR" add -A "openspec/changes/$1" >/dev/null
  git -C "$REPO_DIR" commit -qm "docs(openspec): propose $1"
  git -C "$REPO_DIR" push -q origin "$br"
  git -C "$REPO_DIR" checkout -q main
  git -C "$REPO_DIR" branch -qD "$br"
  git -C "$REPO_DIR" update-ref -d "refs/remotes/origin/$br"
  rm -rf "$REPO_DIR/openspec/changes/$1"
}

# ── 6. propose: публикация вопросов вместо PR ────────────────────────────────
if group "propose: Commit artifacts or publish questions"; then
  new_sandbox; wf_defaults; setctx github.event_name=issues steps.meta.outputs.change=issue-3

  # 6.1 артефактов нет, агент ответил шаблоном шага 1 → ввод задачи потерян (живой issue #4):
  # это дефект автоматизации, джоб обязан покраснеть, а не постить вопрос хозяину
  agent_stream "$SBX/agent.log" "What change do you want to work on? Describe what you want to build or fix."
  setctx "steps.agent.outputs.output_file=$SBX/agent.log"
  run_step propose "Commit artifacts or publish questions"
  assert_rc "шаблонный вопрос шага 1 красит джоб" 1 "$STEP_RC"
  assert_contains "в лог ушёл ::error::" "::error::ввод задачи не дошёл" "$STEP_OUT"
  assert_out "created не выставляется (следующие шаги молчат)" created ''
  assert_comment_contains "в issue — ⚠️ о дефекте" "Агент не получил ввод задачи"
  assert_comment_contains "и явная просьба не отвечать" "отвечать в issue не нужно"
  assert_no_call "пуша не было" "git push"

  # 6.2 настоящий вопрос хозяина — штатный исход: ❓-комментарий, джоб зелёный
  wf_defaults; setctx github.event_name=issues steps.meta.outputs.change=issue-3
  agent_stream "$SBX/agent-quest.log" "1. Файл создать в корне репозитория или в backend/? 2. Нужен ли перевод строки в конце?"
  setctx "steps.agent.outputs.output_file=$SBX/agent-quest.log"
  clear_comments
  run_step propose "Commit artifacts or publish questions"
  assert_rc "настоящий вопрос не красит джоб" 0 "$STEP_RC"
  assert_out "created=false" created false
  assert_comment_contains "вопрос опубликован" "Файл создать в корне репозитория"
  assert_comment_contains "и подсказка, как ответить" "/qoder propose <ваши ответы>"

  # 6.3 вопрос не извлёкся (пустой/отсутствующий лог) → это тоже отказ, а не тишина
  wf_defaults; setctx github.event_name=issues steps.meta.outputs.change=issue-3 steps.agent.outputs.output_file=
  clear_comments
  run_step propose "Commit artifacts or publish questions"
  assert_rc "пустой вывод агента красит джоб" 1 "$STEP_RC"
  assert_contains "и объясняет причину" "не вывел ни текста" "$STEP_OUT"
  assert_comment_contains "в issue — ⚠️ без просьбы ответить" "не задал вопросов"

  # 6.4 артефакты есть → коммит и пуш ветки; тип заголовка агент даёт строкой COMMIT-TYPE
  wf_defaults; setctx github.event_name=issues steps.meta.outputs.change=issue-3
  agent_stream "$SBX/agent-fix.log" "$(printf 'Чанж готов.\nCOMMIT-TYPE: fix\n')"
  setctx "steps.agent.outputs.output_file=$SBX/agent-fix.log"
  mkdir -p "$REPO_DIR/openspec/changes/issue-3/specs/x"
  printf '# proposal\n' > "$REPO_DIR/openspec/changes/issue-3/proposal.md"
  printf '# spec\n' > "$REPO_DIR/openspec/changes/issue-3/specs/x/spec.md"
  clear_comments
  run_step propose "Commit artifacts or publish questions"
  assert_rc "коммит артефактов" 0 "$STEP_RC"
  assert_out "created=true" created true
  assert_remote_branch "ветка улетела в origin" "openspec/issue-3"
  assert_no_comment "комментарий не публикуется"
  assert_out "тип коммита взят из ответа агента" type fix
  assert_contains "заголовок коммита несёт тип агента" "fix(openspec): propose issue-3" \
    "$(git -C "$ORIGIN_DIR" log -1 --format=%s refs/heads/openspec/issue-3 2>/dev/null || true)"

  # 6.5 ветка уже есть в origin, но локального refs/remotes нет (живой прогон issue #4: шаг
  # звал `checkout -b … origin/…` и падал rc 128 «is not a commit») → шаг обязан сделать fetch
  wf_defaults; setctx github.event_name=issues steps.meta.outputs.change=issue-again steps.agent.outputs.output_file=
  origin_branch_at "openspec/issue-again"
  mkdir -p "$REPO_DIR/openspec/changes/issue-again"
  printf '# proposal\n' > "$REPO_DIR/openspec/changes/issue-again/proposal.md"
  run_step propose "Commit artifacts or publish questions"
  assert_rc "повторный прогон поверх существующей ветки" 0 "$STEP_RC"
  assert_remote_branch "openspec/issue-again обновлена" "openspec/issue-again"
  assert_contains "артефакты легли в ветку" "# proposal" "$(origin_file openspec/issue-again openspec/changes/issue-again/proposal.md)"

  # 6.6 каталог чанжа создан, но пустой и текста нет → отказ, а не зелёный прогон
  wf_defaults; setctx github.event_name=issues steps.meta.outputs.change=issue-empty steps.agent.outputs.output_file=
  mkdir -p "$REPO_DIR/openspec/changes/issue-empty"
  clear_comments
  run_step propose "Commit artifacts or publish questions"
  assert_rc "пустой каталог без текста красит джоб" 1 "$STEP_RC"
  assert_out "created не выставляется" created ''
  assert_comment_contains "в issue — ⚠️ о разборе прогона" "не задал вопросов"
  assert_no_call "пустой чанж не улетает в origin" "git push origin openspec/issue-empty"

  # 6.7 каталог пустой, но агент задал настоящий вопрос → штатный ❓-исход
  wf_defaults; setctx github.event_name=issues steps.meta.outputs.change=issue-empty2
  agent_stream "$SBX/agent-empty.log" "Уточни, какой именно файл нужен в корне."
  setctx "steps.agent.outputs.output_file=$SBX/agent-empty.log"
  mkdir -p "$REPO_DIR/openspec/changes/issue-empty2"
  clear_comments
  run_step propose "Commit artifacts or publish questions"
  assert_rc "пустой каталог с вопросом не красит джоб" 0 "$STEP_RC"
  assert_out "created=false (иначе следующий шаг откроет пустой PR)" created false
  assert_comment_contains "хозяин получает вопрос" "какой именно файл"

  # 6.8 повторный прогон дал то же содержимое, что уже лежит в ветке: коммита нет, но ветка
  # валидна → created=true, иначе шаги PR и отчёта пропустятся и issue останется без PR
  kill_sandbox; new_sandbox; wf_defaults
  setctx github.event_name=issues steps.meta.outputs.change=issue-same steps.agent.outputs.output_file=
  seed_branch_with_artifacts issue-same
  mkdir -p "$REPO_DIR/openspec/changes/issue-same"
  printf '# proposal\n' > "$REPO_DIR/openspec/changes/issue-same/proposal.md"
  before="$(origin_commits openspec/issue-same)"
  run_step propose "Commit artifacts or publish questions"
  assert_rc "идентичный повтор не красит джоб" 0 "$STEP_RC"
  assert_out "created=true (PR открывается по существующей ветке)" created true
  assert_eq "нового коммита нет" "$before" "$(origin_commits openspec/issue-same)"
  assert_not_contains "и содержимое не задвоено (cp не лёг внутрь каталога)" "issue-same/issue-same" \
    "$(git -C "$ORIGIN_DIR" ls-tree -r --name-only openspec/issue-same)"

  # 6.9 повторный прогон с другим содержимым → коммит поверх ветки (без force)
  kill_sandbox; new_sandbox; wf_defaults
  setctx github.event_name=issues steps.meta.outputs.change=issue-v2 steps.agent.outputs.output_file=
  seed_branch_with_artifacts issue-v2
  mkdir -p "$REPO_DIR/openspec/changes/issue-v2"
  printf '# proposal v2\n' > "$REPO_DIR/openspec/changes/issue-v2/proposal.md"
  before="$(origin_commits openspec/issue-v2)"
  run_step propose "Commit artifacts or publish questions"
  assert_rc "обновлённые артефакты закоммичены" 0 "$STEP_RC"
  assert_out "created=true" created true
  assert_contains "в ветке лежат новые артефакты" "# proposal v2" "$(origin_file openspec/issue-v2 openspec/changes/issue-v2/proposal.md)"
  # git в этом контуре не мокнут, поэтому факт пуша проверяется состоянием origin, а не CALLS_LOG
  assert_eq "поверх ветки лёг ровно один коммит" "$((before + 1))" "$(origin_commits openspec/issue-v2)"

  # 6.10 «(empty content)» — заглушка qodercli вместо пустого финального сообщения: для propose
  # это тот же дефект, что и пустой вывод, а не вопрос хозяину (тот же класс, что run 46894682705)
  kill_sandbox; new_sandbox; wf_defaults
  setctx github.event_name=issues steps.meta.outputs.change=issue-ghost steps.agent.outputs.output_file=
  agent_stream "$SBX/agent-ghost.log" '(empty content)'
  setctx "steps.agent.outputs.output_file=$SBX/agent-ghost.log"
  clear_comments
  run_step propose "Commit artifacts or publish questions"
  assert_rc "заглушка вместо вопроса красит джоб propose" 1 "$STEP_RC"
  assert_comment_contains "в issue — ⚠️ про разбор прогона" "не создал артефакты и не задал вопросов"
  assert_not_contains "❓ с текстом-заглушкой не публикуется" "(empty content)" "$(comments_posted)"
  kill_sandbox
fi

# ── 6b. propose: тип коммита из ответа агента ────────────────────────────────
# Заголовок squash-коммита в main совпадает с заголовком PR, поэтому тип (feat/fix/…) должен
# описывать суть чанжа, а не быть «docs(openspec)» для любой задачи. Ответ агента — недокументированный
# ввод: всё, чего нет в списке COMMIT_TYPES, уходит в фолбэк.
if group "propose: тип коммита из ответа агента"; then
  propose_type() { # <финальное сообщение агента> → output type шага коммита
    kill_sandbox; new_sandbox; wf_defaults
    setctx github.event_name=issues steps.meta.outputs.change=issue-ct
    agent_stream "$SBX/agent-ct.log" "$1"
    setctx "steps.agent.outputs.output_file=$SBX/agent-ct.log"
    mkdir -p "$REPO_DIR/openspec/changes/issue-ct"
    printf '# proposal\n' > "$REPO_DIR/openspec/changes/issue-ct/proposal.md"
    run_step propose "Commit artifacts or publish questions"
    out type
  }
  assert_eq "COMMIT-TYPE: fix → fix" fix "$(propose_type 'Готово.
COMMIT-TYPE: fix')"
  assert_eq "регистр и markdown-обёртка не важны" docs "$(propose_type '**COMMIT-TYPE:** Docs')"
  assert_eq "пояснение в скобках не мешает" fix "$(propose_type 'COMMIT-TYPE: fix (исправление бага)')"
  assert_eq "значение в бэктиках" perf "$(propose_type 'COMMIT-TYPE: `perf`')"
  assert_eq "несколько строк — берётся последняя" chore "$(propose_type 'COMMIT-TYPE: feat
COMMIT-TYPE: chore')"
  assert_eq "тип вне списка → фолбэк" feat "$(propose_type 'COMMIT-TYPE: unicorn')"
  assert_eq "строки нет → фолбэк" feat "$(propose_type 'Готово, артефакты записаны.')"
  assert_eq "ключ строчными буквами" fix "$(propose_type 'commit-type: FIX')"

  # строчная служебная строка вырезается из вопроса так же: ключ агент может написать в любом
  # регистре, а технический мусор хозяину показывать нельзя
  kill_sandbox; new_sandbox; wf_defaults
  setctx github.event_name=issues steps.meta.outputs.change=issue-ctl
  agent_stream "$SBX/agent-ctl.log" "$(printf '1. Кладём файл в docs или в корень?\ncommit-type: fix\n')"
  setctx "steps.agent.outputs.output_file=$SBX/agent-ctl.log"
  run_step propose "Commit artifacts or publish questions"
  assert_rc "строчная служебная строка не ломает ветку вопроса" 0 "$STEP_RC"
  assert_comment_contains "вопрос опубликован" "Кладём файл в docs"
  assert_not_contains "строчная служебная строка тоже вырезана" "commit-type" "$(comments_posted)"

  # служебная строка не должна уезжать в вопрос хозяину
  kill_sandbox; new_sandbox; wf_defaults
  setctx github.event_name=issues steps.meta.outputs.change=issue-ctq
  agent_stream "$SBX/agent-ctq.log" "$(printf '1. Файл в корень или в docs?\nCOMMIT-TYPE: feat\n')"
  setctx "steps.agent.outputs.output_file=$SBX/agent-ctq.log"
  run_step propose "Commit artifacts or publish questions"
  assert_rc "вопрос со служебной строкой остаётся зелёным" 0 "$STEP_RC"
  assert_comment_contains "вопрос опубликован" "Файл в корень или в docs"
  assert_not_contains "COMMIT-TYPE из тела вопроса вырезан" "COMMIT-TYPE" "$(comments_posted)"
  kill_sandbox
fi

# ── 7. propose: открытие PR ──────────────────────────────────────────────────
if group "propose: Open proposal PR"; then
  new_sandbox; wf_defaults
  setctx steps.meta.outputs.change=issue-3 steps.commit.outputs.type=fix \
    "steps.meta.outputs.title=Создать в корне текстовый файл"
  run_step propose "Open proposal PR"
  assert_rc "PR создан" 0 "$STEP_RC"
  assert_call "gh pr create вызван" "gh pr create"
  body="$(jq -r '.[0].body' "$MOCK_STATE/prs.json")"
  title="$(jq -r '.[0].title' "$MOCK_STATE/prs.json")"
  base="$(jq -r '.[0].baseRefName' "$MOCK_STATE/prs.json")"
  assert_contains "тело связывает PR с issue" "Closes #3" "$body"
  assert_contains "и маркером чанжа" "OpenSpec-Change: issue-3" "$body"
  assert_contains "в теле есть подсказки команд" "/qoder apply" "$body"
  assert_eq "base — ветка по умолчанию" "main" "$base"
  # заголовок PR = заголовок squash-коммита в main: тип из ответа агента + заголовок issue
  assert_eq "заголовок PR: тип агента и текст issue" "fix: Создать в корне текстовый файл" "$title"
  assert_contains "тип зафиксирован в теле PR" "OpenSpec-Commit-Type: fix" "$body"

  # нет типа от агента (пустой output) и нет заголовка issue → фолбэки, PR всё равно создаётся;
  # prs.json очищается, иначе шаг выйдет по проверке «PR уже есть для ветки»
  wf_defaults; setctx steps.meta.outputs.change=issue-3 steps.commit.outputs.type= steps.meta.outputs.title=
  set_prs '[]'
  : > "$CALLS_LOG"
  run_step propose "Open proposal PR"
  assert_rc "PR создаётся и без типа, и без заголовка" 0 "$STEP_RC"
  title="$(jq -r '.[0].title' "$MOCK_STATE/prs.json")"
  body="$(jq -r '.[0].body' "$MOCK_STATE/prs.json")"
  assert_contains "заголовок с фолбэком feat и именем чанжа" "feat: propose issue-3" "$title"
  assert_contains "фолбэк зафиксирован и в теле PR" "OpenSpec-Commit-Type: feat" "$body"

  wf_defaults; setctx steps.meta.outputs.change=issue-3
  set_prs '[{"number":9,"headRefName":"openspec/issue-3","baseRefName":"main","title":"t","body":"OpenSpec-Change: issue-3","state":"open","url":"https://github.example/pull/9"}]'
  : > "$CALLS_LOG"
  run_step propose "Open proposal PR"
  assert_rc "второй прогон не плодит PR" 0 "$STEP_RC"
  assert_no_call "gh pr create не вызван" "gh pr create"

  # Все PR ветки смёржены (issue #9: оба PR pomenyay-soderzhimoe влиты) — новый цикл
  # по тому же слагу обязан открыть новый PR, а не ссылаться на закрытый
  wf_defaults; setctx steps.meta.outputs.change=issue-3 steps.commit.outputs.type=fix \
    "steps.meta.outputs.title=Создать в корне текстовый файл"
  set_prs '[{"number":11,"headRefName":"openspec/issue-3","baseRefName":"main","title":"t","body":"","state":"merged","url":"https://github.example/pull/11"}]'
  : > "$CALLS_LOG"
run_step propose "Open proposal PR"
  assert_rc "смёрженные PR не блокируют новый цикл" 0 "$STEP_RC"
  assert_call "PR создан заново" "gh pr create"
  kill_sandbox
fi

# ── 7a. propose: маркер «в работе» ───────────────────────────────────────────
if group "propose: Mark issue in progress"; then
  new_sandbox; wf_defaults; setctx env.IN_PROGRESS_LABEL=openspec:in-progress
  run_step propose "Mark issue in progress"
  assert_rc "маркер старта зелёный" 0 "$STEP_RC"
  assert_call "лейбл создаётся idempotent" "repos/kaufman-bot/kaufman-bot/labels"
  assert_call "лейбл навешивается на issue" "issues/3/labels"
  assert_comment_contains "стартовый комментарий опубликован" "Задача взята в работу"
  assert_contains "значение лейбла из env подставлено" "labels[]=openspec:in-progress" "$(cat "$CALLS_LOG")"
  kill_sandbox
fi

# ── 8. propose: отчёт в issue ────────────────────────────────────────────────
if group "propose: Report on issue"; then
  new_sandbox; wf_defaults; setctx steps.meta.outputs.change=issue-3
  set_prs '[{"number":9,"headRefName":"openspec/issue-3","baseRefName":"main","title":"t","body":"OpenSpec-Change: issue-3","state":"open","url":"https://github.example/pull/9"}]'
  run_step propose "Report on issue"
  assert_rc "отчёт опубликован" 0 "$STEP_RC"
  assert_comment_contains "в тексте есть ссылка на PR" "https://github.example/pull/9"
  assert_comment_contains "и имя чанжа" "issue-3"
  assert_comment_contains "подсказка следующего этапа (apply)" "/qoder apply"
  assert_comment_contains "подсказка про авто-архив на мерже" "заархивируется автоматически"

  # PR по ветке не нашёлся → шаг обязан остаться зелёным и честно назвать ветку
  wf_defaults; setctx steps.meta.outputs.change=issue-nopr
  set_prs '[]'
  clear_comments
  run_step propose "Report on issue"
  assert_rc "отчёт без PR не падает" 0 "$STEP_RC"
  assert_contains "в лог ушло ::warning::" "::warning::" "$STEP_OUT"
  assert_comment_contains "вместо ссылки — имя ветки" "openspec/issue-nopr"

  # Регресс issue #9: по ветке есть только смёрженный PR — отчёт не ведёт на закрытый
  wf_defaults; setctx steps.meta.outputs.change=issue-3
  set_prs '[{"number":11,"headRefName":"openspec/issue-3","baseRefName":"main","title":"t","body":"","state":"merged","url":"https://github.example/pull/11"}]'
  clear_comments
  run_step propose "Report on issue"
  assert_rc "отчёт при смёрженных PR жив" 0 "$STEP_RC"
  assert_contains "и в лог уходит ::warning::" "::warning::" "$STEP_OUT"
  assert_not_contains "ссылка на смёрженный PR не попала в отчёт" "github.example/pull/11" "$(comments_posted)"
  assert_comment_contains "вместо ссылки — имя ветки" "openspec/issue-3"
  kill_sandbox
fi

# ── 9. command: поиск связанного PR ──────────────────────────────────────────
if group "command: Resolve linked proposal PR"; then
  new_sandbox; wf_defaults; setctx github.event_name=issue_comment

  set_prs '[{"number":9,"headRefName":"openspec/issue-3","baseRefName":"main","title":"t","body":"Closes #3\nOpenSpec-Change: issue-3","state":"open","url":"u"}]'
  run_step command "Resolve linked proposal PR"
  assert_rc "PR найден" 0 "$STEP_RC"
  assert_out "found=true" found true
  assert_out "pr=9" pr 9
  assert_out "head=openspec/issue-3" head openspec/issue-3
  assert_out "change из маркера" change issue-3

  # Closes #30 не должно считаться ответом на issue #3
  set_prs '[{"number":11,"headRefName":"openspec/issue-30","baseRefName":"main","title":"t","body":"Closes #30\nOpenSpec-Change: issue-30","state":"open","url":"u"}]'
  run_step command "Resolve linked proposal PR"
  assert_out "Closes #30 ≠ issue #3" found false

  # маркер без пробела
  set_prs '[{"number":12,"headRefName":"openspec/tight","baseRefName":"main","title":"t","body":"Closes #3\nOpenSpec-Change:tight","state":"open","url":"u"}]'
  run_step command "Resolve linked proposal PR"
  assert_out "маркер без пробела распакован" change tight

  # закрытый PR игнорируется, среди нескольких — правильный
  set_prs '[{"number":13,"headRefName":"openspec/other","baseRefName":"main","title":"t","body":"Closes #13\nOpenSpec-Change: other","state":"open","url":"u"},
           {"number":14,"headRefName":"openspec/mine","baseRefName":"main","title":"t","body":"Closes #3\nOpenSpec-Change: mine","state":"open","url":"u"}]'
  run_step command "Resolve linked proposal PR"
  assert_out "выбран PR этого issue" pr 14
  assert_out "вместе с его веткой" head openspec/mine

  set_prs '[]'
  run_step command "Resolve linked proposal PR"
  assert_out "нет PR → found=false" found false

  run_step command "Report missing PR"
  assert_rc "отчёт об отсутствии PR" 0 "$STEP_RC"
  assert_comment_contains "подсказка про лейбл" "openspec:propose"

  # Тип коммита переиспользуется из тела PR: заголовок squash-коммита в main = заголовок PR,
  # поэтому update/apply не имеют права решать тип заново.
  set_prs '[{"number":9,"headRefName":"openspec/issue-3","baseRefName":"main","title":"t","body":"Closes #3\nOpenSpec-Change: issue-3\nOpenSpec-Commit-Type: fix","state":"open","url":"u"}]'
  run_step command "Resolve linked proposal PR"
  assert_out "тип прочитан из тела PR" commit_type fix

  set_prs '[{"number":9,"headRefName":"openspec/issue-3","baseRefName":"main","title":"t","body":"Closes #3\nOpenSpec-Commit-Type:Docs","state":"open","url":"u"}]'
  run_step command "Resolve linked proposal PR"
  assert_out "маркер без пробела и не в нижнем регистре" commit_type docs

  set_prs '[{"number":9,"headRefName":"openspec/issue-3","baseRefName":"main","title":"t","body":"Closes #3\nOpenSpec-Commit-Type: unicorn","state":"open","url":"u"}]'
  run_step command "Resolve linked proposal PR"
  assert_out "тип вне COMMIT_TYPES → фолбэк" commit_type feat
  assert_contains "прогон честно жалуется на маркер" "нет корректного OpenSpec-Commit-Type" "$STEP_OUT"

  set_prs '[{"number":9,"headRefName":"openspec/issue-3","baseRefName":"main","title":"t","body":"Closes #3\nOpenSpec-Change: issue-3","state":"open","url":"u"}]'
  run_step command "Resolve linked proposal PR"
  assert_out "PR, созданный вручную, получает фолбэк" commit_type feat
  kill_sandbox
fi

# ── 10. command: контекст и публикация вопросов ──────────────────────────────
if group "command: контекст, commit и вопросы"; then
  new_sandbox; wf_defaults
  setctx github.event_name=issue_comment steps.ctx.outputs.head=openspec/issue-3 \
    steps.ctx.outputs.change=issue-3 steps.ctx.outputs.pr=9 needs.preflight.outputs.route=update
  set_comments '[{"user":{"login":"owner"},"created_at":"2026-12-02T08:00:00Z","body":"переделай раздел Acceptance"}]'
  run_step command "Build issue context"
  assert_contains "тред комментариев собран" "переделай раздел Acceptance" "$(out comments)"

  # агент ничего не изменил → вопрос в issue
  agent_stream "$SBX/agent.log" "1. Какой формат файла нужен?\n2. Куда класть?"
  setctx "steps.agentUpdate.outputs.output_file || steps.agentApply.outputs.output_file=$SBX/agent.log"
  run_step command "Commit changes or publish questions"
  assert_rc "шаг зелёный без изменений" 0 "$STEP_RC"
  assert_out "changed=false" changed false
  assert_comment_contains "вопрос опубликован дословно" "Какой формат файла нужен?"
  assert_comment_contains "и подсказка команды" "/qoder update <ваши ответы>"

  # тот же класс дефектов, что и в propose: шаблонный вопрос и пустой вывод красят джоб
  wf_defaults
  setctx github.event_name=issue_comment steps.ctx.outputs.head=openspec/issue-3 \
    steps.ctx.outputs.change=issue-3 steps.ctx.outputs.pr=9 needs.preflight.outputs.route=update
  agent_stream "$SBX/agent-template.log" "What change do you want to work on? Describe what you want to build or fix."
  setctx "steps.agentUpdate.outputs.output_file || steps.agentApply.outputs.output_file=$SBX/agent-template.log"
  clear_comments
  run_step command "Commit changes or publish questions"
  assert_rc "шаблонный вопрос в update красит джоб" 1 "$STEP_RC"
  assert_comment_contains "в issue — ⚠️ о потере ввода" "Агент не получил ввод задачи"
  assert_no_call "пуша с пустым коммитом не было" "git push origin HEAD:openspec/issue-3"

  wf_defaults
  setctx github.event_name=issue_comment steps.ctx.outputs.head=openspec/issue-3 \
    steps.ctx.outputs.change=issue-3 steps.ctx.outputs.pr=9 needs.preflight.outputs.route=apply
  setctx 'steps.agentUpdate.outputs.output_file || steps.agentApply.outputs.output_file='
  clear_comments
  run_step command "Commit changes or publish questions"
  assert_rc "пустой вывод в apply красит джоб" 1 "$STEP_RC"
  assert_contains "и объясняет причину" "не внёс изменений и не задал вопросов" "$STEP_OUT"

  # Регресс живого run 46894682705: qodercli пишет в поток «(empty content)», когда финальное
  # сообщение пустое. Без фильтра это «непустой текст», и воркфлоу публиковал ❓ с просьбой
  # ответить на несуществующий вопрос.
  wf_defaults
  setctx github.event_name=issue_comment steps.ctx.outputs.head=openspec/issue-3 \
    steps.ctx.outputs.change=issue-3 steps.ctx.outputs.pr=9 needs.preflight.outputs.route=apply
  agent_stream "$SBX/agent-empty-content.log" '(empty content)'
  setctx "steps.agentUpdate.outputs.output_file || steps.agentApply.outputs.output_file=$SBX/agent-empty-content.log"
  clear_comments
  run_step command "Commit changes or publish questions"
  assert_rc "заглушка (empty content) красит джоб" 1 "$STEP_RC"
  assert_comment_contains "в issue уходит ⚠️, а не ❓" "Нет ни изменений, ни вопросов"
  assert_not_contains "текст-заглушка хозяину не публикуется" "(empty content)" "$(comments_posted)"

  # …но если рядом есть настоящий вопрос, он остаётся штатным исходом: заглушка вырезается,
  # а остальной текст публикуется.
  wf_defaults
  setctx github.event_name=issue_comment steps.ctx.outputs.head=openspec/issue-3 \
    steps.ctx.outputs.change=issue-3 steps.ctx.outputs.pr=9 needs.preflight.outputs.route=apply
  agent_stream "$SBX/agent-mixed.log" "$(printf '(empty content)\n1. Кладём файл в корень или в docs?')"
  setctx "steps.agentUpdate.outputs.output_file || steps.agentApply.outputs.output_file=$SBX/agent-mixed.log"
  clear_comments
  run_step command "Commit changes or publish questions"
  assert_rc "вопрос рядом с заглушкой — штатный исход" 0 "$STEP_RC"
  assert_out "изменений нет" changed false
  assert_comment_contains "опубликован сам вопрос" "Кладём файл в корень" "$(comments_posted)"
  assert_not_contains "заглушка вырезана из тела" "(empty content)" "$(comments_posted)"

  # Регресс whitelist-путей: `/qoder apply` создаёт код репозитория, а не только openspec/ —
  # новый файл в корне живым прогоном не коммитился и терялся при зелёном джобе.
  wf_defaults
  setctx github.event_name=issue_comment steps.ctx.outputs.head=openspec/issue-3 \
    steps.ctx.outputs.change=issue-3 steps.ctx.outputs.pr=9 needs.preflight.outputs.route=apply
  printf 'Hello World!\n' > "$REPO_DIR/hello-world.txt"
  clear_comments
  run_step command "Commit changes or publish questions"
  assert_rc "новый файл вне openspec/ коммичится" 0 "$STEP_RC"
  assert_out "changed=true для файла в корне" changed true
  assert_contains "содержимое дошло до head-ветки" "Hello World!" \
    "$(origin_file openspec/issue-3 hello-world.txt)"

  # изменения есть → коммит и пуш в head-ветку PR; тип берётся из ctx (он прочитан из тела PR)
  wf_defaults
  setctx github.event_name=issue_comment steps.ctx.outputs.head=openspec/issue-3 \
    steps.ctx.outputs.change=issue-3 steps.ctx.outputs.pr=9 steps.ctx.outputs.commit_type=fix \
    needs.preflight.outputs.route=update
  git -C "$REPO_DIR" push -q origin "main:openspec/issue-3" 2>/dev/null
  mkdir -p "$REPO_DIR/openspec/changes/issue-3"
  printf '# proposal updated\n' > "$REPO_DIR/openspec/changes/issue-3/proposal.md"
  clear_comments
  run_step command "Commit changes or publish questions"
  assert_rc "изменения закоммичены" 0 "$STEP_RC"
  assert_out "changed=true" changed true
  assert_no_comment "без вопроса в issue"
  remote_subject="$(git -C "$ORIGIN_DIR" log -1 --format=%s refs/heads/openspec/issue-3 2>/dev/null || true)"
  assert_contains "коммит дошёл до head-ветки" "fix(openspec): update #3" "$remote_subject"
  # маркер в заголовке уезжает в squash-коммит и глушит pull_request: closed после мержа
  assert_not_contains "в заголовке нет [skip ci]" "[skip ci]" "$remote_subject"

  # ctx не отдал тип (PR создан вручную без маркера) → фолбэк feat, коммит всё равно лёг
  wf_defaults
  setctx github.event_name=issue_comment steps.ctx.outputs.head=openspec/issue-3 \
    steps.ctx.outputs.change=issue-3 steps.ctx.outputs.pr=9 steps.ctx.outputs.commit_type= \
    needs.preflight.outputs.route=update
  mkdir -p "$REPO_DIR/openspec/changes/issue-3"
  printf '# proposal updated v2\n' > "$REPO_DIR/openspec/changes/issue-3/proposal.md"
  clear_comments
  run_step command "Commit changes or publish questions"
  assert_rc "коммит без типа не падает" 0 "$STEP_RC"
  assert_contains "без типа берётся фолбэк feat" "feat(openspec): update #3" \
    "$(git -C "$ORIGIN_DIR" log -1 --format=%s refs/heads/openspec/issue-3 2>/dev/null || true)"

  set_prs '[{"number":9,"headRefName":"openspec/issue-3","baseRefName":"main","title":"t","body":"Closes #3\nOpenSpec-Change: issue-3","state":"open","url":"u"}]'
  clear_comments
  run_step command "Report on issue"
  assert_rc "отчёт готов" 0 "$STEP_RC"
  assert_comment_contains "номер PR в отчёте" "PR #9"
  assert_comment_contains "подсказка apply для update" "/qoder apply"
  assert_comment_contains "и продолжение правок" "ещё замечание"

  # PR из контекста не читается (номера нет в gh) → fallback на номер из ctx, шаг жив
  wf_defaults
  setctx github.event_name=issue_comment steps.ctx.outputs.head=openspec/issue-3 \
    steps.ctx.outputs.change=issue-3 steps.ctx.outputs.pr=27 needs.preflight.outputs.route=apply
  clear_comments
  run_step command "Report on issue"
  assert_rc "отчёт без читаемого PR не падает" 0 "$STEP_RC"
  assert_comment_contains "номер взят из контекста" "PR #27"
  assert_comment_contains "подсказка про ревью и мерж" "ревью PR #27"
  assert_comment_contains "и про авто-архив" "заархивируется автоматически"
  kill_sandbox
fi

# ── 10a. command: маркер «в работе» ──────────────────────────────────────────
if group "command: Mark issue in progress"; then
  new_sandbox; wf_defaults; setctx github.event_name=issue_comment \
    needs.preflight.outputs.route=apply env.IN_PROGRESS_LABEL=openspec:in-progress \
    steps.ctx.outputs.found=true steps.ctx.outputs.change=issue-3 steps.ctx.outputs.pr=9
  run_step command "Mark issue in progress"
  assert_rc "маркер старта зелёный" 0 "$STEP_RC"
  assert_call "лейбл навешивается на issue" "issues/3/labels"
  assert_comment_contains "в тексте маршрут" "/qoder apply"
  assert_comment_contains "и имя чанжа" "issue-3"
  kill_sandbox
fi

# ── 11. archive: маркер и пуш в main ─────────────────────────────────────────
if group "archive: Read change marker + Commit archive to main"; then
  new_sandbox; wf_defaults; setctx github.event_name=pull_request github.event.pull_request.base.ref=main

  setctx "github.event.pull_request.body=Closes #3
OpenSpec-Change: issue-3"
  run_step archive "Read change marker"
  assert_out "чанж из маркера" change issue-3
  assert_out "issue из Closes в теле PR" issue 3
  assert_rc "шаг зелёный" 0 "$STEP_RC"

  # ручной PR с маркером, но без Closes: issue пуст — комментарии старта/итога пропускаются
  wf_defaults; setctx github.event_name=pull_request github.event.pull_request.base.ref=main \
    "github.event.pull_request.body=OpenSpec-Change: issue-3"
  run_step archive "Read change marker"
  assert_rc "маркер без Closes зелёный" 0 "$STEP_RC"
  assert_out "issue пустой" issue ''

  wf_defaults; setctx github.event_name=pull_request github.event.pull_request.base.ref=main \
    "github.event.pull_request.body=никакого маркера"
  run_step archive "Read change marker"
  assert_ne "без маркера шаг падает" 0 "$STEP_RC"
  assert_contains "и говорит почему" "no OpenSpec-Change marker" "$STEP_OUT"

  # перенос каталога в archive/ должен долететь до main
  wf_defaults; setctx github.event_name=pull_request steps.ctx.outputs.change=issue-3 \
    github.event.pull_request.base.ref=main
  mkdir -p "$REPO_DIR/openspec/changes/issue-3" "$REPO_DIR/openspec/changes/archive"
  printf '# proposal\n' > "$REPO_DIR/openspec/changes/issue-3/proposal.md"
  git -C "$REPO_DIR" add -A >/dev/null && git -C "$REPO_DIR" commit -qm seed
  git -C "$REPO_DIR" push -q origin main
  git -C "$REPO_DIR" mv "openspec/changes/issue-3" "openspec/changes/archive/2026-12-02-issue-3"
  run_step archive "Commit archive to main"
  assert_rc "архив закоммичен" 0 "$STEP_RC"
  remote_subject="$(git -C "$ORIGIN_DIR" log -1 --format=%s refs/heads/main 2>/dev/null || true)"
  assert_contains "пуш в main случился" "chore(openspec): archive issue-3" "$remote_subject"
  assert_not_contains "архивный коммит без [skip ci]" "[skip ci]" "$remote_subject"

  wf_defaults; setctx github.event_name=pull_request steps.ctx.outputs_change= steps.ctx.outputs.change=issue-3 \
    github.event.pull_request.base.ref=main
  run_step archive "Commit archive to main"
  assert_rc "чанжа уже нет, изменений нет — шаг не падает" 0 "$STEP_RC"
  assert_contains "и честно рапортует" "чанжа issue-3 уже нет" "$STEP_OUT"

  # каталог чанжа на месте, а изменений нет = агент не выполнил архивирование: тихий
  # зелёный прогон здесь маскировал бы несработанную команду
  wf_defaults; setctx github.event_name=pull_request steps.ctx.outputs.change=issue-still \
    github.event.pull_request.base.ref=main
  mkdir -p "$REPO_DIR/openspec/changes/issue-still"
  printf '# proposal\n' > "$REPO_DIR/openspec/changes/issue-still/proposal.md"
  git -C "$REPO_DIR" add -A >/dev/null && git -C "$REPO_DIR" commit -qm seed-still
  git -C "$REPO_DIR" push -q origin main
  run_step archive "Commit archive to main"
  assert_rc "неархивированный чанж красит шаг" 1 "$STEP_RC"
  assert_contains "и объясняет причину" "не заархивирован" "$STEP_OUT"

  # «в работе» и итог: лейбл ставится в начале, снимается отчётом после успешного архива
  wf_defaults; setctx github.event_name=pull_request steps.ctx.outputs.change=issue-3 \
    steps.ctx.outputs.issue=3 github.event.pull_request.base.ref=main \
    github.event.pull_request.number=9 env.IN_PROGRESS_LABEL=openspec:in-progress
  run_step archive "Mark issue in progress"
  assert_rc "маркер старта зелёный" 0 "$STEP_RC"
  assert_call "лейбл навешивается на issue" "issues/3/labels"
  assert_comment_contains "стартовый комментарий с PR" "PR #9"
  run_step archive "Report archive on issue"
  assert_rc "итоговый отчёт зелёный" 0 "$STEP_RC"
  assert_call "лейбл снят" "issues/3/labels/openspec:in-progress"
  assert_comment_contains "итог с подсказкой следующего чанжа" "openspec:propose"

  # issue не определён → оба шага молча пропускаются (дубль if внутри тела)
  wf_defaults; setctx github.event_name=pull_request steps.ctx.outputs.change=issue-3 \
    steps.ctx.outputs.issue= github.event.pull_request.base.ref=main
  clear_comments
  run_step archive "Mark issue in progress"
  assert_rc "без issue шаг жив" 0 "$STEP_RC"
  assert_no_comment "комментарий не публикуется"
  clear_comments
  run_step archive "Report archive on issue"
  assert_rc "итоговый без issue жив" 0 "$STEP_RC"
  assert_no_comment "и итог не публикуется"
  kill_sandbox
fi

# ── 11b. archive: CLI-шаг вместо агента ──────────────────────────────────────
if group "archive: Archive change (openspec CLI)"; then
  new_sandbox; wf_defaults; setctx github.event_name=pull_request steps.ctx.outputs.change=issue-3
  # мок openspec до установки отвечает 127 — как в раннере без npm i -g
  run_step archive "Install OpenSpec CLI"
  assert_rc "openspec установлен" 0 "$STEP_RC"
  run_step archive "Archive change (openspec CLI)"
  assert_rc "CLI-архив зелёный" 0 "$STEP_RC"
  assert_call "вызов с --yes --json" "openspec archive issue-3 --yes --json"
  assert_out "сводка totals в выходе шага" summary "sync: ADDED 1, MODIFIED 0, REMOVED 0, RENAMED 0"

  # сводка CLI-шага попадает в итоговый комментарий на issue
  wf_defaults; setctx github.event_name=pull_request steps.ctx.outputs.change=issue-3 \
    steps.ctx.outputs.issue=3 github.event.pull_request.base.ref=main \
    env.IN_PROGRESS_LABEL=openspec:in-progress \
    'steps.archive.outputs.summary=sync: ADDED 1, MODIFIED 0, REMOVED 0, RENAMED 0'
  clear_comments
  run_step archive "Report archive on issue"
  assert_rc "итог со сводкой зелёный" 0 "$STEP_RC"
  assert_call "лейбл снят" "issues/3/labels/openspec:in-progress"
  assert_comment_contains "сводка totals в комментарии" "openspec archive: sync: ADDED 1"
  kill_sandbox
fi

# ── 12. установка OpenSpec CLI во всех трёх джобах ───────────────────────────
if group "установка OpenSpec CLI"; then
  new_sandbox; wf_defaults
  for job in propose command archive; do
    run_step "$job" "Install OpenSpec CLI"
    assert_rc "$job: npm i -g @fission-ai/openspec" 0 "$STEP_RC"
  done
  assert_call "версия пинится из env" "@fission-ai/openspec@1.16.0"
  # реальный смысл этого шага — чтобы `openspec` был найден следующими шагами
  assert_path_exists "после установки бинарник появился в PATH-каталоге" "$MOCK_STATE/bin/openspec"
  openspec --version > /dev/null 2>&1
  assert_rc "и вызывается без 127" 0 "$?"
  kill_sandbox
fi

# ── 13. промпты агент-шагов: контекст подставляется целиком ──────────────────
if group "промпты агента"; then
  new_sandbox; wf_defaults
  setctx steps.meta.outputs.title="Создать в корне текстовый файл" \
    steps.meta.outputs.change=issue-3 \
    steps.ctx2.outputs.context="## Тело issue:\nсоздать notes.txt" \
    steps.cmt.outputs.comments="— owner (2026-12-02T08:00:00Z): переделай приёмку" \
    steps.ctx.outputs.change=issue-3 steps.ctx.outputs.head=openspec/issue-3 steps.ctx.outputs.pr=9 \
    steps.agent.outputs.output_file="$SBX/agent.log" \
    needs.preflight.outputs.route=update \
    "github.event.comment.body=/qoder update переделай приёмку" \
    github.event.pull_request.base.ref=main
  ctxset 'steps.agentUpdate.outputs.output_file || steps.agentApply.outputs.output_file' "$SBX/agent.log"

  render() { # файл с ${EXPR_NNN} → текст с подставленными значениями контекста
    local text ord val
    text="$(cat "$1")"
    ctx_apply
    while IFS=$'\t' read -r ord val; do
      [ -f "$CTX_DIR/$ord" ] && val="$(cat "$CTX_DIR/$ord")" || val=''
      text="${text//\$\{EXPR_$ord\}/$val}"
    done < "$WORK_DIR/exprs.txt"
    printf '%s' "$text"
  }

  p_propose="$(render "$WORK_DIR/propose"/07__run-qoder-agent-propose.with)"
  assert_contains "propose: заголовок issue в промпте" "Создать в корне текстовый файл" "$p_propose"
  assert_contains "propose: имя чанжа названо" "Имя чанжа (используй дословно): issue-3" "$p_propose"
  assert_contains "propose: файл команды подключён явно" ".qoder/commands/opsx/propose.md" "$p_propose"
  assert_contains "propose: контекст issue встроен" "## Тело issue:" "$p_propose"
  assert_contains "propose: ветка прояснения закрыта" "clarify material ambiguity" "$p_propose"
  # обратный контракт ответа: без этой клаузулы агент не выдаёт тип, а группа 6b подаёт ответ
  # вручную и дефекта не увидит
  assert_contains "propose: промпт требует COMMIT-TYPE" 'COMMIT-TYPE: <тип>' "$p_propose"
  assert_not_contains "propose: не осталось необработанных подстановок" '${{' "$p_propose"

  # Регресс живого прогона issue #3/#4: qodercli 0.1.18 не доносит аргументы слэш-команды
  # до модели, поэтому промпт обязан быть самодостаточным текстом, а не вызовом /opsx:*.
  # (archive-джоба перешла на openspec CLI — агентного промпта больше нет.)
  prompt_body() { # $1 — .with агент-шага: тело `prompt: |` без ведущего отступа
    render "$1" | awk '/^prompt: *\|/ {f=1; next} f' | sed -E 's/^  //'
  }
  for j in "propose/07__run-qoder-agent-propose" "command/08__run-qoder-agent-update" \
           "command/09__run-qoder-agent-apply"; do
    first="$(prompt_body "$WORK_DIR/$j.with" | awk 'NF {print; exit}')"
    case "$first" in
      /*) case_fail "$j: промпт не начинается со слэш-команды" "первая строка: $first" ;;
      *) case_pass "$j: промпт не начинается со слэш-команды" ;;
    esac
    assert_contains "$j: workflow-файл команды назван в промпте" \
      ".qoder/commands/opsx/" "$(prompt_body "$WORK_DIR/$j.with")"
  done

  p_update="$(render "$WORK_DIR/command"/08__run-qoder-agent-update.with)"
  assert_contains "update: замечание хозяина в промпте" "/qoder update переделай приёмку" "$p_update"
  assert_contains "update: тред комментариев в промпте" "переделай приёмку" "$p_update"
  p_apply="$(render "$WORK_DIR/command"/09__run-qoder-agent-apply.with)"
  assert_contains "apply: имя чанжа в промпте" "Change name: issue-3" "$p_apply"
  for j in "propose/07__run-qoder-agent-propose" "command/08__run-qoder-agent-update" \
           "command/09__run-qoder-agent-apply"; do
    assert_contains "$j: вызов с --yolo (без него headless висит на подтверждении)" \
      "--yolo" "$(render "$WORK_DIR/$j.with")"
  done

  # Регресс живого `/qoder update` в issue #4 (комментарий 13:10): агент вывел список правок и
  # попросил «Подтвердите эти правки словом да», ничего не записав — ветка changed=false ушла в ❓.
  # Причина не в уточняющем вопросе, а в интерактивном гейте самой команды («Confirm and apply»,
  # «Prompt user for confirmation to continue»): в headless некому подтверждать, поэтому промпт
  # обязан объявлять подтверждение полученным.
  assert_contains "update: гейт подтверждения объявлен пройденным" \
    "считается полученным" "$(prompt_body "$WORK_DIR/command/08__run-qoder-agent-update.with")"
  assert_contains "update: правки применяются сразу, без просьбы «да»" \
    "Применяй правки к файлам в рабочем" "$(prompt_body "$WORK_DIR/command/08__run-qoder-agent-update.with")"
  # Tripwire: формулировки привязаны к реальным шагам генерируемых команд — если openspec CLI
  # перепишет update.md и назовёт гейт иначе, промпт станет слепым.
  assert_file_contains "гейт есть в команде update" "Confirm and apply" \
    "$REPO_ROOT/.qoder/commands/opsx/update.md"
  # Ветка «Explicit OpenSpec request → stop and ask how to proceed» тоже интерактивная: проект
  # уже инициализирован, спрашивать про init/store не у кого.
  for j in "propose/07__run-qoder-agent-propose" "command/08__run-qoder-agent-update" \
           "command/09__run-qoder-agent-apply"; do
    assert_contains "$j: ветка init/store закрыта" "проект уже инициализирован" \
      "$(prompt_body "$WORK_DIR/$j.with")"
  done
  assert_file_contains "ветка init/store есть в команде propose" "ask how to proceed" \
    "$REPO_ROOT/.qoder/commands/opsx/propose.md"

  # Экономный режим (живые прогоны: apply гонял run-tests.sh + mutation-check.sh + actionlint
  # в раннере — до 8 минут из 15; propose читал сам воркфлоу и перечитывал записанные файлы).
  for j in "propose/07__run-qoder-agent-propose" "command/08__run-qoder-agent-update" \
           "command/09__run-qoder-agent-apply"; do
    assert_contains "$j: экономный режим объявлен" "Экономный режим" \
      "$(prompt_body "$WORK_DIR/$j.with")"
  done
  for j in "command/08__run-qoder-agent-update" "command/09__run-qoder-agent-apply"; do
    assert_contains "$j: запрет контуров CI назван по именам" "mutation-check" \
      "$(prompt_body "$WORK_DIR/$j.with")"
  done
  p_propose_body="$(prompt_body "$WORK_DIR/propose/07__run-qoder-agent-propose.with")"
  assert_contains "propose: запрет чтения CI-конфигов" "Не читай .github/workflows/" "$p_propose_body"
  assert_contains "propose: запрет перечитывания записанного" "не перечитывай" "$p_propose_body"

  # Tripwire: детект потерянного ввода привязан к живой фразе из файла команды. Если OpenSpec
  # перезапишет propose.md и фраза уйдёт, guard в воркфлоу станет слепым.
  lost_re="$(awk -F'\t' '$1=="LOST_INPUT_RE" {print $2; exit}' "$WORK_DIR/GLOBAL.env")"
  assert_contains "LOST_INPUT_RE доходит до шагов" "change do you want to work on" "$lost_re"
  assert_file_contains "фраза из регулярки есть в команде propose" \
    "What change do you want to work on?" "$REPO_ROOT/.qoder/commands/opsx/propose.md"
  # главное: регулярка обязана срабатывать именно на эту цитату, иначе guard всегда молчит
  if printf '%s' "What change do you want to work on? Describe what you want to build or fix." \
       | grep -qE "$lost_re"; then
    case_pass "регулярка ловит шаблонную фразу из команды"
  else
    case_fail "регулярка ловит шаблонную фразу из команды" "RE=[$lost_re]"
  fi
  # Та же механика для заглушки пустого ответа qodercli: матчить ровно её и не трогать вопрос.
  empty_re="$(awk -F'\t' '$1=="EMPTY_ANSWER_RE" {print $2; exit}' "$WORK_DIR/GLOBAL.env")"
  assert_contains "EMPTY_ANSWER_RE доходит до шагов" "empty content" "$empty_re"
  if printf '(empty content)' | grep -qE "$empty_re"; then
    case_pass "регулярка ловит заглушку пустого ответа"
  else
    case_fail "регулярка ловит заглушку пустого ответа" "RE=[$empty_re]"
  fi
  if printf '1. Кладём файл в корень или в docs?' | grep -qE "$empty_re"; then
    case_fail "регулярка не трогает настоящий вопрос" "RE=[$empty_re]"
  else
    case_pass "регулярка не трогает настоящий вопрос"
  fi
  kill_sandbox
fi

# ── 14. статика: ссылки на outputs/inputs (lint-refs.sh) ──────────────────
if group "статика: ссылки outputs"; then
  LINT="$ROOT/tests/openspec-qoder/lint-refs.sh"

  out="$(bash "$LINT" "$WF_FILE" 2>&1)"; rc=$?
  [ -z "$out" ] || printf '%s\n' "$out" | sed 's/^/      /'
  assert_rc "воркфлоу: все steps./needs./inputs.-ссылки разрешимы" 0 "$rc"

  cat > "$RUN_TMP/wf-clean.yml" <<'YML'
name: Clean
on:
  workflow_dispatch:
    inputs:
      mode:
        default: 'tooling'
jobs:
  gate:
    runs-on: ubuntu-latest
    outputs:
      route: ${{ steps.g.outputs.route }}
    steps:
      - name: g
        id: g
        run: |
          echo "route=propose" >> "$GITHUB_OUTPUT"
      - name: agent
        id: agent
        uses: some/action@v1
      - name: reads agent
        if: steps.g.outputs.route == 'propose'
        env:
          X: ${{ steps.agent.outputs.output_file }}
          M: ${{ github.event.inputs.mode }}
        run: |
          echo "x=$X"
  after:
    needs: gate
    if: needs.gate.outputs.route == 'propose'
    runs-on: ubuntu-latest
    steps:
      - run: echo ok
YML
  out="$(bash "$LINT" "$RUN_TMP/wf-clean.yml" 2>&1)"; rc=$?
  [ -z "$out" ] || printf '%s\n' "$out" | sed 's/^/      /'
  assert_rc "корректная фикстура: линтер молчит (в т.ч. output джоба ссылается на шаг ниже)" 0 "$rc"

  cat > "$RUN_TMP/wf-broken.yml" <<'YML'
name: Broken
on:
  workflow_dispatch:
    inputs:
      mode:
        default: 'tooling'
jobs:
  gate:
    runs-on: ubuntu-latest
    outputs:
      route: ${{ steps.g.outputs.never }}
    steps:
      - name: g
        id: g
        if: steps.nope.outputs.x == '1'
        run: |
          echo "route=propose" >> "$GITHUB_OUTPUT"
      - name: dup
        id: g
        env:
          Y: ${{ steps.third.outputs.k }}
        run: |
          echo "other=1" >> "$GITHUB_OUTPUT"
      - name: third
        id: third
        env:
          Z: ${{ steps.g.outputs.never2 }}
        run: |
          echo "k=1" >> "$GITHUB_OUTPUT"
      - name: agent
        id: agent
        uses: some/action@v1
      - name: reads agent
        run: |
          echo "v=${{ steps.agent.outputs.whatever }}"
  after:
    needs: gate
    if: needs.gate.outputs.missing == '1' || needs.works.outputs.route == 'x' || github.event.inputs.zzz == 'y'
    runs-on: ubuntu-latest
    steps:
      - run: echo ok
YML
  out="$(bash "$LINT" "$RUN_TMP/wf-broken.yml" 2>&1)"; rc=$?
  assert_ne "битая фикстура: линтер падает" 0 "$rc"
  assert_contains "ловит несуществующий id шага" "шаг с id: nope не объявлен" "$out"
  assert_contains "ловит ссылку на шаг ниже по файлу" "не раньше" "$out"
  assert_contains "ловит output, который шаг не пишет" "никогда не пишет output never2" "$out"
  assert_contains "ловит то же в jobs.*.outputs" "никогда не пишет output never " "$out"
  assert_contains "ловит дубликат id" "id: g объявлен дважды" "$out"
  assert_contains "ловит не объявленный output джоба" "не объявил его в jobs.gate.outputs" "$out"
  assert_contains "ловит ссылку на несуществующий джоб" "needs.works: джоб works не объявлен" "$out"
  assert_contains "ловит необъявленный input" "input zzz не объявлен" "$out"
  assert_not_contains "output из uses-экшена не считается ошибкой" "steps.agent.outputs.whatever" "$out"
fi

# ── 13. статические проверки ─────────────────────────────────────────────────
if group "статика: флаги gh и покрытие шагов"; then
  # 13.1 каждый использованный в шагах флаг gh существует в реальной CLI
  LINT_GH="$ROOT/tests/openspec-qoder/lint-gh-flags.sh"
  if [ -n "$REAL_GH" ]; then
    out="$(GH_BIN="$REAL_GH" bash "$LINT_GH" "$WORK_DIR" --cache "$RUN_TMP/ghcache" 2>&1)"; rc=$?
    if [ "$rc" = 3 ]; then
      case_fail "линтер флагов gh работает" "$out"
    elif [ "$rc" != 0 ]; then
      printf '%s\n' "$out" | sed 's/^/    /'
      case_fail "все флаги gh валидны у реальной CLI" "см. список выше"
    else
      case_pass "все флаги gh валидны у реальной CLI (api/pr list/pr view/pr create)"
    fi

    # самопроверка: линтер обязан находить подставные баги (иначе его «ОК» ничего не значит)
    mkdir -p "$RUN_TMP/lint-bad" "$RUN_TMP/lint-good"
    cat > "$RUN_TMP/lint-bad/bad.sh" <<'EOS'
set -euo pipefail
# gh pr view не принимает --head: это комментарий, он не проверяется
gh pr view --repo x/y --head openspec/z --json url --jq .url
gh pr views --repo x/y
gh api "repos/x/y/issues/3" --jq .title --not-a-flag
printf '%s\n' "gh pr list --head" > /dev/null
EOS
    cat > "$RUN_TMP/lint-good/good.sh" <<'EOS'
set -euo pipefail
gh pr list --repo x/y --head openspec/z --json number --jq '.[0].number'
gh pr view --repo x/y openspec/z --json url --jq .url
gh pr create --repo x/y --base main --head openspec/z --title t --body-file f
gh api -X POST "repos/x/y/issues/3/comments" -f body="Closes #3 --not-a-flag"
EOS
    out="$(GH_BIN="$REAL_GH" bash "$LINT_GH" "$RUN_TMP/lint-bad" --cache "$RUN_TMP/ghcache" 2>&1)"; rc=$?
    assert_ne "самопроверка: битый вызов ловится" 0 "$rc"
    assert_contains "самопроверка: лишний флаг pr view" "у «gh pr view» нет флага --head" "$out"
    assert_contains "самопроверка: выдуманная подкоманда" "нет подкоманды «gh pr views»" "$out"
    assert_contains "самопроверка: лишний флаг api" "у «gh api» нет флага --not-a-flag" "$out"
    assert_not_contains "самопроверка: флаг из комментария не проверяется" "нет флага --head:" "$out"
    assert_not_contains "самопроверка: флаг внутри строки-аргумента не проверяется" "gh pr list» нет флага --head" "$out"
    out="$(GH_BIN="$REAL_GH" bash "$LINT_GH" "$RUN_TMP/lint-good" --cache "$RUN_TMP/ghcache" 2>&1)"; rc=$?
    [ -z "$out" ] || printf '%s\n' "$out" | sed 's/^/    /'
    assert_rc "самопроверка: корректные вызовы не дают ложных срабатываний" 0 "$rc"
  else
    # тихий пропуск сделал бы группу «зелёной» без самой содержательной проверки
    case_fail "gh доступен для проверки флагов" "REAL_GH пуст — проверка флагов не выполнена"
  fi

  # 13.2 в извлечённых скриптах не осталось неотработанных ${{ }}
  if grep -rlF '${{' "$WORK_DIR"/*/*.sh > /dev/null 2>&1; then
    case_fail "run-блоки не содержат ${{ }}" "$(grep -rlF '${{' "$WORK_DIR"/*/*.sh | tr '\n' ' ')"
  else
    case_pass "все выражения вынесены в env/with (run-чище)"
  fi

  # 14 покрытие: каждый run-блок должен быть исполнен хотя бы одним тестом
  total=$(find "$WORK_DIR" -name '*.sh' | sort | wc -l | tr -d ' ')
  done_n=$(sort -u "$COVERED" | grep -c . || true)
  if [ "$total" = "$done_n" ]; then
    case_pass "все run-блоки воркфлоу исполнены тестами ($done_n из $total)"
  else
    case_fail "покрытие шагов" "исполнено $done_n из $total"
    comm -23 <(find "$WORK_DIR" -name '*.sh' | sort) <(sort -u "$COVERED") | sed 's|.*/|      не тестировался: |'
  fi

  # 15 все ${{ }}-выражения воркфлоу хотя бы раз получают значение в тестах
  unset_cnt=0
  while IFS=$'\t' read -r ord expr; do
    grep -qxF "$ord" "$SET_EXPRS" || { unset_cnt=$((unset_cnt + 1)); printf '      не задано в тестах: %s\n' "$expr"; }
  done < "$WORK_DIR/exprs.txt"
  if [ "$unset_cnt" = 0 ]; then case_pass "все выражения подставляются тестами"; else
    case_fail "все выражения подставляются тестами" "не задано $unset_cnt"
  fi

  # 13.6 бот-коммиты без [skip ci]: squash-мерж переносит заголовки всех коммитов PR в
  # сообщение merge-коммита, и GitHub по маркеру не создаёт ни run на push в main, ни
  # pull_request: closed — архив чанжа теряется целиком (PR #5, merge 8cf21a0).
  bad_lines="$(grep -n 'git commit -m' "$WF_FILE" | grep -F '[skip ci]' | tr '\n' ' ')"
  if [ -z "$bad_lines" ]; then
    case_pass "воркфлоу нигде не пишет [skip ci]"
  else
    case_fail "бот-коммиты без [skip ci]" "$bad_lines"
  fi
  # tripwire: места коммита на месте, иначе проверка выше «почернела» бы от удаления шага
  wf_src="$(cat "$WF_FILE")"
  assert_contains "коммит propose присутствует" 'git commit -m "$ctype(openspec): propose' "$wf_src"
  assert_contains "коммит update/apply присутствует" 'git commit -m "$ctype(openspec): $ROUTE' "$wf_src"
  assert_contains "коммит archive присутствует" 'git commit -m "chore(openspec): archive' "$wf_src"

  # 13.7 тип коммита: константы и клаузула промпта на месте. Без них агент перестанет выдавать
  # COMMIT-TYPE (или в заголовок поедёт произвольный текст), а поведенческие тесты группы 6b этого
  # не заметят — они подают ответ агента вручную.
  assert_contains "allowlist типов объявлен в env" "COMMIT_TYPES: 'feat fix" "$wf_src"
  assert_contains "фолбэк типа объявлен в env" "COMMIT_TYPE_FALLBACK: 'feat'" "$wf_src"
  assert_contains "маркер типа в теле PR объявлен в env" "COMMIT_TYPE_MARKER: 'OpenSpec-Commit-Type'" "$wf_src"
fi

# ── 15. сам харнесс: экстрактор, двойники и счётчики покрытого ────────────────
# Без этого «156 PASS» могут означать «не проверено ничего»: харнесс обязан
# показывать, что он реально исполняет run-блоки и двойники реально валидируют gh.
if group "самопроверка харнесса"; then
  # 15.1 независимый пересчёт run-блоков прямо по YAML + согласованность EXPR
  yaml_runs="$(grep -cE '^[[:space:]]*run:' "$WF_FILE")"
  step_runs="$(find "$WORK_DIR" -name '*.sh' | wc -l | tr -d ' ')"
  assert_ne "экстрактор что-то нашёл" 0 "$step_runs"
  assert_eq "каждый run:-блок YAML стал отдельным скриптом" "$yaml_runs" "$step_runs"
  # каждый EXPR_NNN в извлечённых файлах обязан быть в справочнике, и наоборот
  cat "$WORK_DIR"/GLOBAL.env "$WORK_DIR"/*.job.env "$WORK_DIR"/*/*.env \
      "$WORK_DIR"/*/*.with "$WORK_DIR"/*/*.sh "$WORK_DIR"/*/*.meta > "$RUN_TMP/all-expr.raw" 2>/dev/null
  used="$(grep -o 'EXPR_[0-9]\+' "$RUN_TMP/all-expr.raw" | sed 's/EXPR_//' | sort -u)"
  declared="$(cut -f1 "$WORK_DIR/exprs.txt" | sort -u)"
  assert_eq "все ссылки \${EXPR_NNN} объявлены в exprs.txt и наоборот" "$declared" "$used"
  # в исходнике не осталось env/-with-выражений, которые экстрактор не вынес
  missing=0
  while read -r e; do
    [ -n "$e" ] || continue
    grep -qF "$e" "$WORK_DIR/exprs.txt" || { printf '      выражение не вынесено в env/with: %s\n' "$e"; missing=$((missing + 1)); }
  done < <(awk '
    function ind(s) { match(s, /^[ \t]*/); return RLENGTH }
    {
      t = $0; sub(/^[ \t]+/, "", t); d = ind($0)
      if (inblk) { if (d > blkind) print t; else inblk = 0 }
      if (!inblk && t ~ /^(env|with):[ \t]*$/) { inblk = 1; blkind = d }
    }' "$WF_FILE" | grep -o '\${{[^}]*}}' | sed 's/\${{ *//; s/ *}}//' | sort -u \
             | cut -d' ' -f1 | grep -E '^(steps|needs|inputs|github\.event\.inputs)\.' | sed 's/\.[^.]*$//')
  assert_eq "каждое env-/with-выражение воркфлоу попало в справочник" 0 "$missing"

  # 15.2 синтетический воркфлоу: инлайновый run, block run, env, with, if, id
  mkdir -p "$RUN_TMP/synth"
  cat > "$RUN_TMP/synth.yml" <<'YML'
name: Synth
on:
  workflow_dispatch:
    inputs:
      who:
        default: 'x'
jobs:
  a:
    env:
      TOP: one
    steps:
      - name: inline
        id: inl
        run: echo "v=2" >> "$GITHUB_OUTPUT"
      - name: blocked
        id: blk
        env:
          WHO: ${{ github.event.inputs.who }}
        if: steps.inl.outputs.v == '2'
        run: |
          echo "TOP=$TOP WHO=$WHO" >> "$GITHUB_OUTPUT"
  b:
    needs: a
    if: needs.a.outputs.v == '2'
    steps:
      - uses: some/action@v1
        with:
          prompt: hello ${{ needs.a.outputs.v }}
YML
  bash "$ROOT/tests/openspec-qoder/extract-steps.sh" "$RUN_TMP/synth.yml" "$RUN_TMP/synth" > /dev/null 2>&1
  assert_rc "экстрактор работает на синтетическом YAML" 0 "$?"
  assert_eq "инлайновый run извлечён" 1 "$(find "$RUN_TMP/synth/a" -name '*inline*.sh' | wc -l | tr -d ' ')"
  assert_contains "блок run: | извлечён целиком" 'echo "TOP=$TOP' \
    "$(cat "$(find "$RUN_TMP/synth/a" -name '*blocked*.sh' | head -1)" 2>/dev/null)"
  assert_contains "\${{ }} заменён на EXPR-переменную" 'EXPR_' \
    "$(cat "$(find "$RUN_TMP/synth/a" -name '*blocked*.env' | head -1)" 2>/dev/null)"
  assert_file_contains "env джоба собран парой KEY<TAB>VALUE" "$(printf 'TOP\tone')" \
    "$RUN_TMP/synth/a.job.env"
  assert_file_contains "if/-условие сохранено в мета шага" "if=steps.inl.outputs.v" \
    "$(find "$RUN_TMP/synth/a" -name '*blocked*.meta' | head -1)"
  assert_file_contains "with:-блок агента сохранён" "hello " \
    "$(find "$RUN_TMP/synth/b" -name '*.with' | head -1)"
  kill_sandbox; new_sandbox; wf_defaults
  run_step preflight "Evaluate gate"
  assert_ne "шаг реально исполняется (есть лог)" 0 "${#STEP_OUT}"
  kill_sandbox
fi

# ── 16. двойники: gh валидирует флаги, jq читает stream-json ──────────────────
if group "самопроверка двойников"; then
  new_sandbox
  export CALLS_LOG="$SBX/c2.log" MOCK_STATE="$SBX/state2"
  mkdir -p "$MOCK_STATE"; : > "$CALLS_LOG"
  printf '[]\n' > "$MOCK_STATE/prs.json"
  printf '{"number":9,"title":"T"}\n' > "$MOCK_STATE/issue.json"
  cp "$WORK_DIR"/flags_*.txt "$MOCK_STATE/" 2>/dev/null || true

  "$MOCKS/gh" pr view --repo x/y --head openspec/z --json url > /dev/null 2>&1
  assert_ne "двойник gh отбивает несуществующий флаг (gh pr view --head)" 0 "$?"
  # двойник npm: без реального установочного файла openspec обязан быть 127,
  # после npm i -g — работать (иначе «тулинг зелёный» ничего не значит)
  assert_ne "двойник openspec отсутствует до установки (127, а не тихий ОК)" 0 "$($MOCKS/openspec --version >/dev/null 2>&1; echo $?)"
  "$MOCKS/npm" i -g "@fission-ai/openspec@1.16.0" > /dev/null 2>&1
  assert_path_exists "npm i -g кладёт бинарник в $MOCK_STATE/bin" "$MOCK_STATE/bin/openspec"
  assert_contains "после установки openspec отвечает версией" "1.16.0" "$($MOCKS/openspec --version)"
  "$MOCKS/gh" pr list --repo x/y --head openspec/z --json number > /dev/null 2>&1
  assert_rc "двойник gh принимает легитимный --head у pr list" 0 "$?"
  set_prs '[{"number":9,"headRefName":"openspec/z","state":"open","url":"u"}]'
  outv="$($MOCKS/gh pr view 9 --repo x/y --json url --jq .url 2>&1)"
  assert_eq "gh pr view читается позиционным аргументом (как в исправленном шаге)" "u" "$outv"
  emptyv="$($MOCKS/gh pr list --repo x/y --head nope --json number --jq '.[0].number' 2>&1)"
  assert_eq "пустой результат --jq это пустая строка, а не «null»" "" "$emptyv"

  # stream-json → текст ровно тем jq-выражением, что стоит в воркфлоу
  mkdir -p "$SBX/sj"; stream="$SBX/sj/agent.log"
  printf '%s\n' \
    '{"type":"system","subtype":"init"}' \
    '{"type":"assistant","subtype":"message","message":{"content":[{"type":"tool_use","name":"Bash"}]}}' \
    '{"type":"assistant","subtype":"message","message":{"content":[{"type":"text","text":"вопрос 1"},{"type":"text","text":"вопрос 2"}]}}' \
    '{"type":"result","subtype":"success"}' > "$stream"
  txt="$(jq -Rr 'fromjson? | select(.type=="assistant" and .subtype=="message") | .message.content[]? | select(.type=="text") | .text' "$stream")"
  assert_contains "jq достаёт первый text из stream-json" "вопрос 1" "$txt"
  assert_contains "и второй" "вопрос 2" "$txt"
  assert_not_contains "service-блоки не попадают" "tool_use" "$txt"

  # разбор GITHUB_OUTPUT: и k=v, и k<<DELIM
  printf 'k=v\nher<<EOF\nстрока1\nстрока2\nEOF\n' > "$SBX/gho"
  assert_eq "output_get читает k=v" "v" "$(output_get "$SBX/gho" k)"
  assert_eq "output_get читает многострочный k<<DELIM" "строка1
строка2" "$(output_get "$SBX/gho" her)"

  # Регресс самого харнесса: assert_contains был построен на `printf | grep -q`, и при
  # `set -o pipefail` досрочный выход grep обрывал printf (SIGPIPE, rc 141) — проверка
  # большого текста (весь воркфлоу) время от времени красилась без дефекта в коде.
  sp="$PASS"; sf="$FAIL"
  big="$(printf 'x%.0s' {1..200000})needle-в-конце"
  PASS=0; FAIL=0
  { for _ in 1 2 3 4 5; do assert_contains '' 'needle-в-конце' "$big"; done; } >/dev/null
  hp="$PASS"; hf="$FAIL"
  PASS=0; FAIL=0
  { for _ in 1 2 3; do assert_contains '' 'нет-такой-иглы' "$big"; done; } >/dev/null
  hn="$FAIL"; hm="$PASS"
  PASS="$sp"; FAIL="$sf"
  if [ "$hp" = 5 ] && [ "$hf" = 0 ]; then
    case_pass "assert_contains на 200 КБ не даёт ложных фейлов (pipefail + SIGPIPE)"
  else
    case_fail "assert_contains краснеет на длинном тексте без причины" "pass=$hp fail=$hf"
  fi
  if [ "$hn" = 3 ] && [ "$hm" = 0 ]; then
    case_pass "assert_contains по-прежнему ловит отсутствие подстроки"
  else
    case_fail "assert_contains стал слепым (игла отсутствовала, фейлов: $hn)" "pass=$hm"
  fi
  kill_sandbox
fi

hdr "итог"
printf '%s PASS: %d%s, %sFAIL: %d%s\n' "$C_G" "$PASS" "$C_0" "$C_R" "$FAIL" "$C_0"
[ "$FAIL" -eq 0 ] || exit 1
