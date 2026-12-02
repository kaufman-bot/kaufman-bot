#!/usr/bin/env bash
# Общая библиотека харнесса: песочница (git-репозиторий с локальным remote, HOME,
# двойники gh/npm), подстановка контекста GitHub в шаги и проверки.
# Подключается из run-tests.sh.

# ── пути и режим ─────────────────────────────────────────────────────────────
HERE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$HERE_DIR/../.." && pwd)"
WF_FILE="${WF_FILE:-$REPO_ROOT/.github/workflows/openspec-qoder.yml}"
MOCKS="$HERE_DIR/mocks/bin"
STEPS_DIR="$WORK_DIR/steps"
COVERED="$WORK_DIR/covered.txt"

PASS=0; FAIL=0; CASE=""
if [ -t 1 ]; then C_G=$'\033[32m'; C_R=$'\033[31m'; C_Y=$'\033[33m'; C_0=$'\033[0m'
else C_G=''; C_R=''; C_Y=''; C_0=''; fi

say()  { printf '%s\n' "$*"; }
hdr()  { printf '\n\033[1m%s\033[0m\n' "$*"; }

case_fail() {
  FAIL=$((FAIL + 1))
  printf '  %s✗ %s%s\n' "$C_R" "$1" "$C_0"
  shift
  for l in "$@"; do printf '      %s\n' "$l"; done
}
case_pass() { PASS=$((PASS + 1)); printf '  %s✓%s %s\n' "$C_G" "$C_0" "$1"; }

# ── проверки ─────────────────────────────────────────────────────────────────
assert_eq() { # <что> <ожидаем> <факт>
  if [ "$2" = "$3" ]; then case_pass "$1"; else case_fail "$1" "ожидал: [$2]" "получил: [$3]"; fi
}
assert_ne() {
  if [ "$2" != "$3" ]; then case_pass "$1"; else case_fail "$1" "значение не должно быть [$3]"; fi
}
assert_contains() { # <что> <подстрока> <текст>
  # Сравнение внутри bash, а не `printf | grep -q`: при pipefail досрочный выход grep
  # обрывает printf (SIGPIPE, rc 141), и проверка большого текста время от времени
  # красится без всякого дефекта в воркфлоу.
  if [[ "$3" == *"$2"* ]]; then case_pass "$1"
  else case_fail "$1" "нет подстроки: [$2]" "текст: $(printf '%s' "$3" | head -c 1500)"; fi
}
assert_not_contains() {
  if [[ "$3" == *"$2"* ]]; then case_fail "$1" "неожиданно есть: [$2]"
  else case_pass "$1"; fi
}
assert_file_contains() { # <что> <подстрока> <файл>
  if [ -f "$3" ] && grep -qF -- "$2" "$3"; then case_pass "$1"
  else case_fail "$1" "в $3 нет [$2]" "$(tail -c 1500 "${3:-/dev/null}" 2>/dev/null)"; fi
}
assert_rc() { # <что> <ожидаемый rc> <факт>
  if [ "$2" = "$3" ]; then case_pass "$1 (rc=$3)"; else
    case_fail "$1" "ожидал rc=$2, получил rc=$3" "$([ "$3" = 124 ] && echo 'шаг не завершился за STEP_TIMEOUT — вечное ожидание')"
  fi
}
assert_call() { # <что> <подстрока вызова>
  if grep -qF -- "$2" "$CALLS_LOG"; then case_pass "$1"
  else case_fail "$1" "нет вызова [$2]" "вызовы: $(cat "$CALLS_LOG")"; fi
}
assert_no_call() {
  if grep -qF -- "$2" "$CALLS_LOG"; then case_fail "$1" "неожиданный вызов [$2]"
  else case_pass "$1"; fi
}
assert_remote_branch() { # <что> <ветка>
  if git -C "$ORIGIN_DIR" rev-parse --verify --quiet "refs/heads/$2" > /dev/null; then
    case_pass "$1"; else case_fail "$1" "в origin нет ветки $2"; fi
}
# Состояние после actions/checkout@v4 (fetch-depth: 1, только default-ветка): `ls-remote` ветку
# видит, а локального refs/remotes/origin/<ветка> нет — ровно на этом живой прогон issue #4 и падал
# (`fatal: 'origin/openspec/…' is not a commit`). Пуш из REPO_DIR такой кейс не воспроизводит:
# он обновляет remote-tracking ссылку локально, поэтому ветку в origin заводим в обход клона.
origin_branch_at() { # <ветка> [базовый ref]
  git -C "$ORIGIN_DIR" update-ref "refs/heads/$1" "${2:-$(git -C "$REPO_DIR" rev-parse main)}"
}
origin_file() { git -C "$ORIGIN_DIR" show "$1:$2" 2>/dev/null; } # <ветка> <путь>
origin_commits() { git -C "$ORIGIN_DIR" rev-list --count "$1" 2>/dev/null; } # <ветка>
assert_path_exists() { [ -e "$2" ] && case_pass "$1" || case_fail "$1" "нет пути $2"; }

# ── контекст GitHub → EXPR_* ─────────────────────────────────────────────────
expr_ord() { # <текст выражения без {{ }}> → NNN
  awk -F'\t' -v e="$1" '$2 == e { print $1; exit }' "$WORK_DIR/exprs.txt"
}
ctxset() { # <выражение> <значение> (значение может быть многострочным — как тело PR или комментарий)
  local ord; ord="$(expr_ord "$1")"
  [ -n "$ord" ] || { printf 'ctxset: выражение не найдено в воркфлоу: %s\n' "$1" >&2; return 1; }
  printf '%s' "$2" > "$CTX_DIR/$ord"
  printf '%s\n' "$ord" >> "$SET_EXPRS"
}
ctx_apply() { # собранные значения экспортируем; остальные EXPR_* — пустые (как на раннере при пустом контексте)
  local ord
  while read -r ord; do
    if [ -f "$CTX_DIR/$ord" ]; then export "EXPR_$ord=$(cat "$CTX_DIR/$ord")"; else export "EXPR_$ord="; fi
  done < <(cut -f1 "$WORK_DIR/exprs.txt")
}
ctx_reset() { rm -rf "$CTX_DIR"; mkdir -p "$CTX_DIR"; }

# ── песочница ────────────────────────────────────────────────────────────────
new_sandbox() {
  SBX="$(mktemp -d "${TMPDIR:-/tmp}/oqtest.XXXXXX")"
  ORIGIN_DIR="$SBX/origin.git"
  SBX_REPO="$SBX/repo"
  export HOME="$SBX/home"
  mkdir -p "$HOME" "$SBX/bin"

  git init -q --bare "$ORIGIN_DIR"
  git -C "$ORIGIN_DIR" symbolic-ref HEAD refs/heads/main

  git init -q "$SBX_REPO"
  git -C "$SBX_REPO" symbolic-ref HEAD refs/heads/main
  git -C "$SBX_REPO" config user.name tester
  git -C "$SBX_REPO" config user.email t@example.com

  # содержимое, которое есть в реальном репозитории и нужно шагам
  cd "$SBX_REPO"
  mkdir -p openspec/changes .qoder/commands/opsx .qoder/skills/demo backend frontend docs
  printf '# repo\n' > README.md
  printf 'schema: spec-driven\n' > openspec/config.yaml
  printf '# propose\n' > .qoder/commands/opsx/propose.md
  printf '# apply\n' > .qoder/commands/opsx/apply.md
  printf '# skill\n' > .qoder/skills/demo/SKILL.md
  printf 'x\n' > backend/main.ts
  printf 'y\n' > frontend/main.ts
  printf 'z\n' > docs/README.md
  git add -A >/dev/null && git commit -qm init
  git remote add origin "$ORIGIN_DIR"
  git push -q origin main >/dev/null 2>&1

  export REPO_DIR="$SBX_REPO"
  export MOCK_STATE="$SBX/state" CALLS_LOG="$SBX/calls.log"
  mkdir -p "$MOCK_STATE"
  # справочники разрешённых флагов gh (строятся один раз в run-tests.sh)
  cp "$WORK_DIR"/flags_*.txt "$MOCK_STATE/" 2>/dev/null || true
  : > "$CALLS_LOG"
  printf '[]\n' > "$MOCK_STATE/prs.json"
  printf '{"number":3,"title":"Создать в корне текстовый файл","body":"Создать notes.txt"}\n' > "$MOCK_STATE/issue.json"
  printf '[]\n' > "$MOCK_STATE/comments.json"
  printf 'admin\n' > "$MOCK_STATE/role.txt"

  # PATH: сначала двойники, потом реальное окружение; $MOCK_STATE/bin — для npm -g
  export PATH="$MOCKS:$MOCK_STATE/bin:$PATH"
  export GITHUB_ENV="$SBX/github.env" GITHUB_PATH="$SBX/github.path"
  : > "$GITHUB_ENV"; : > "$GITHUB_PATH"
}

kill_sandbox() { # выходим из песочницы и возвращаем HOME: иначе bash жалуется на
  # getcwd, а gh не может прочитать --help из мёртвого каталога
  cd "${REAL_HOME:-/}" 2>/dev/null || cd /
  [ -n "${REAL_HOME:-}" ] && export HOME="$REAL_HOME"
  [ -n "${SBX:-}" ] && rm -rf "$SBX"; SBX=''; }

# ── запуск шага ──────────────────────────────────────────────────────────────
step_base() { # <job> <подстрока имени> → базовый путь
  awk -F'\t' -v j="$1" -v n="$2" '$2 == j && index($4, n) { print $1; exit }' "$WORK_DIR/MANIFEST"
}
step_wd() { # <base> → working-directory шага (пусто — значит корень репозитория)
  awk -F'\t' -v b="$1" '$1 == b { print $8; exit }' "$WORK_DIR/MANIFEST"
}
STEP_RC=0
STEP_OUT=''      # stdout+stderr последнего шага
LAST_OUTFILE=''  # файл GITHUB_OUTPUT последнего шага

run_step() { # <job> <подстрока имени> [KEY=VALUE ...]
  local job="$1" name="$2"; shift 2
  local base; base="$(step_base "$job" "$name")"
  if [ -z "$base" ]; then case_fail "шаг найден в YAML" "нет шага '$name' в джобе $job (экстрактор его не извлёк)"; return 97; fi
  printf '%s.sh\n' "$base" >> "$COVERED"

  local script="$base.sh"
  [ -f "$script" ] || { case_fail "у шага есть run-блок" "$script отсутствует"; return 96; }

  local outfile="$base.out"; : > "$outfile"
  LAST_OUTFILE="$outfile"
  local summary="$base.summary"; : > "$summary"
  LAST_SUMMARY="$summary"

  # env: workflow → job → step (+ перекрывающие KEY=VAL из теста)
  local envargs=() line k v
  local files=("$WORK_DIR/GLOBAL.env" "$WORK_DIR/$job.job.env" "$base.env")
  ctx_apply
  for line in "$@"; do
    k="${line%%=*}"; v="${line#*=}"
    envargs+=("$k=$v")
  done
  local tmpenv="$base.runenv"
  : > "$tmpenv"
  local kv=()
  for f in "${files[@]}"; do
    [ -f "$f" ] || continue
    while IFS=$'\t' read -r k v; do
      [ -n "$k" ] || continue
      v="$(eval "printf '%s' \"$v\"" 2>/dev/null || printf '%s' "$v")"
      kv+=("$k=$v")
      printf '%s=%s\n' "$k" "$v" >> "$tmpenv"
    done < "$f"
  done

  # Раннер вызывает run: как `bash --noprofile --norc -e -o pipefail`, поэтому и здесь
  # те же флаги (STEP_SHELL_OPTS), иначе шаг, который на раннере упал бы на первой
  # неневольной ошибке, в тесте проходит зелёным. STEP_TIMEOUT страховит от вечного
  # ожидания: зависший шаг должен быть засчитан как фейл, а не повесить суиту.
  local shell_opts="${STEP_SHELL_OPTS:--e -o pipefail}"
  # working-directory из YAML: шаг обязан запускаться там же, где его запускает раннер,
  # иначе relative-пути внутри шага проверяются в неверном каталоге (ложная зелёность)
  local wd cwd
  wd="$(step_wd "$base")"
  cwd="$REPO_DIR${wd:+/$wd}"
  (
    cd "$cwd" || exit 91
    env GITHUB_OUTPUT="$outfile" GITHUB_STEP_SUMMARY="$summary" \
      "${kv[@]+"${kv[@]}"}" "${envargs[@]+"${envargs[@]}"}" \
      timeout "${STEP_TIMEOUT:-120}" bash $shell_opts "$script"
  ) > "$base.log" 2>&1
  STEP_RC=$?
  STEP_OUT="$(cat "$base.log")"
  export STEP_RC
  if [ "${OQ_DEBUG:-0}" = 1 ]; then
    printf '  \033[2m[debug] %s rc=%s\033[0m\n' "$(basename "$base")" "$STEP_RC"
    sed 's/^/  \033[2m| \033[0m/' "$base.log"
    printf '  \033[2menv: %s\033[0m\n' "$(tr '\n' ' ' < "$tmpenv")"
    tail -5 "$CALLS_LOG" | sed 's/^/  \033[2m$ \033[0m/'
  fi
  return $STEP_RC
}

out() { # <ключ> — значение из GITHUB_OUTPUT последнего шага
  output_get "$LAST_OUTFILE" "$1"
}
output_get() {
  local f="$1" k="$2"
  [ -f "$f" ] || { printf ''; return; }
  awk -v k="$k" '
    index($0, k "<<") == 1 { d = substr($0, index($0, "<<") + 2); cap = 1; buf = ""; next }
    cap { if ($0 == d) { cap = 0; printf "%s", buf; last = 1 } else { buf = buf $0 "\n" }; next }
    index($0, k "=") == 1 { val = substr($0, length(k) + 2) }
    END { if (!last && val != "") printf "%s\n", val }
  ' "$f"
}

assert_out() { # <что> <ключ> <ожидаемое>
  assert_eq "$1" "$3" "$(out "$2")"
}
assert_out_contains() { assert_contains "$1" "$2" "$(out "$3")"; }

comments_posted() { cat "$MOCK_STATE/comments_posted.txt" 2>/dev/null; }
clear_comments() { rm -f "$MOCK_STATE/comments_posted.txt"; }
assert_comment_contains() { assert_contains "$1" "$2" "$(comments_posted)"; }
assert_no_comment() {
  if [ -s "$MOCK_STATE/comments_posted.txt" ]; then case_fail "$1" "комментарий опубликован: $(comments_posted | head -5)"
  else case_pass "$1"; fi
}

# симуляция stream-json из qodercli (то, что лежит в steps.agent.outputs.output_file):
# одна JSON-строка на сообщение — ровно тот формат, который читает `jq -Rr 'fromjson?'`
agent_stream() { # <файл-назначения> <текст assistant-сообщения>
  local f="$1" t="$2"
  jq -cn --arg t "$t" '{type:"system",subtype:"init"} , {type:"assistant", subtype:"message", message:{content:[{type:"text", text:$t}]}}' > "$f"
}

set_prs() { printf '%s\n' "$1" > "$MOCK_STATE/prs.json"; }
set_issue() { printf '%s\n' "$1" > "$MOCK_STATE/issue.json"; }
set_comments() { printf '%s\n' "$1" > "$MOCK_STATE/comments.json"; }
set_role() { printf '%s\n' "$1" > "$MOCK_STATE/role.txt"; }
