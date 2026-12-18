#!/usr/bin/env bash
# Тесты bash-скриптов локального пайплайна: start-dev.sh, start-prod.sh,
# scripts/docker-health.sh, scripts/dev-tunnel-access.sh и .husky/pre-commit.
#
# Класс проверяемых дефектов — «тихо висящий» и «тихо зелёный»: скрипт, который
# ждёт несуществующий контейнер вечность, и хук, который молча игнорирует падение
# форматтера и стейджит всю рабочую копию. Сеть, docker и npm не используются:
# docker/npx/tuna подменяются двойниками, хук проверяется в песочном git-репозитории
# с двойником prettier.
#
#   usage: bash tests/ops-scripts/run-tests.sh [--filter <подстрока группы>]
set -uo pipefail

FILTER=''
while [ $# -gt 0 ]; do
  case "$1" in
    --filter) FILTER="${2-}"; shift 2 ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "неизвестный аргумент: $1" >&2; exit 2 ;;
  esac
done

for t in git sed awk grep timeout jq; do
  command -v "$t" > /dev/null || { echo "нужен $t в PATH" >&2; exit 2; }
done

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# OPS_ROOT указывает, какой экземпляр проверяемых скриптов брать (мутационные прогоны
# подкладывают копию дерева с возвращённым дефектом; mocks всегда из реального ROOT)
OPS="${OPS_ROOT:-$ROOT}"
BASE_TMP="${TMPDIR:-$ROOT/tmp}"
mkdir -p "$BASE_TMP"
RUN_TMP="$(mktemp -d "$BASE_TMP/opsrun.XXXXXX")"
MOCKS="$ROOT/tests/ops-scripts/mocks/bin"
export CALLS_LOG="$RUN_TMP/calls.log"
: > "$CALLS_LOG"

PASS=0
FAIL=0
GROUP=''
hdr() { printf '\n%s\n' "$1"; }
case_pass() { PASS=$((PASS + 1)); printf '  \xe2\x9c\x93 %s\n' "$1"; }
case_fail() {
  FAIL=$((FAIL + 1))
  printf '  \xe2\x9c\x97 %s\n      %s\n' "$1" "$2"
}
group() { GROUP="$1"; [ -z "$FILTER" ] || case "$GROUP" in *"$FILTER"*) : ;; *) return 1 ;; esac; hdr "$GROUP"; return 0; }

assert_rc() { # <что> <ожидаемый rc> <фактический rc>
  if [ "$2" = "$3" ]; then case_pass "$1"; else case_fail "$1" "ожидал rc=$2, получил rc=$3"; fi
}
assert_eq() {
  if [ "$2" = "$3" ]; then case_pass "$1"; else
    case_fail "$1" "ожидал: [$2]; получил: [$3]"
  fi
}
assert_contains() {
  if printf '%s' "$3" | grep -qF -- "$2"; then case_pass "$1"; else
    case_fail "$1" "нет подстроки [$2]; текст: $(printf '%s' "$3" | head -5)"
  fi
}
assert_ne_zero() { # <что> <rc>
  if [ "$2" != 0 ]; then case_pass "$1"; else case_fail "$1" "ожидал ненулевой rc, получил 0"; fi
}
# состояние двойников docker/tuna не должно перетекать между кейсами
kill_mock_state() {
  export DOCKER_HEALTH_STATUS='' DOCKER_INSPECT_FAIL='' DOCKER_HEALTH_SEQUENCE='' PRETTIER_MODE=''
  export TUNA_TUNNELS='' TUNA_TUNNEL_PORT='' TUNA_TUNNEL_ACTIVE='' TUNA_LIST_FAIL=''
  rm -f "$RUN_TMP/docker-seq.pos"
}
assert_not_contains() {
  if printf '%s' "$3" | grep -qF -- "$2"; then
    case_fail "$1" "неожиданно есть [$2]"
  else case_pass "$1"; fi
}
assert_call() { # <что> <подстрока вызова>
  if grep -qF -- "$2" "$CALLS_LOG"; then case_pass "$1"; else
    case_fail "$1" "нет вызова [$2]; вызовы: $(tr '\n' ' ' < "$CALLS_LOG")"
  fi
}
assert_no_call() {
  if grep -qF -- "$2" "$CALLS_LOG"; then
    case_fail "$1" "неожиданный вызов [$2]"
  else case_pass "$1"; fi
}
reset_calls() { : > "$CALLS_LOG"; }
use_mocks() { PATH="$MOCKS:$PATH"; export PATH; export DOCKER_SEQ_POS="$RUN_TMP/docker-seq.pos"; }

cleanup() { rm -rf "$RUN_TMP"; }
trap cleanup EXIT

# ── 1. wait_healthy ──────────────────────────────────────────────────────────
if group "docker-health: wait_healthy"; then
  use_mocks
  # shellcheck source=../../scripts/docker-health.sh
  . "$OPS/scripts/docker-health.sh"
  # timeout запускает только внешние команды, поэтому функция экспортируется в bash -c
  export -f wait_healthy
  export HEALTH_WAIT_TRIES=3 HEALTH_WAIT_INTERVAL=0

  out="$(DOCKER_HEALTH_STATUS=healthy timeout 20 bash -c 'wait_healthy kaufman-bot-db' 2>&1)"; rc=$?
  assert_rc "healthy сразу → 0" 0 "$rc"
  assert_contains "сообщение о healthy" "kaufman-bot-db is healthy" "$out"

  out="$(DOCKER_HEALTH_STATUS=none timeout 20 bash -c 'wait_healthy kaufman-bot-db' 2>&1)"; rc=$?
  assert_rc "статус никогда не healthy → падает, а не висит" 1 "$rc"
  [ "$rc" = 124 ] && case_fail "ожидание ограничено по времени" "timeout 20 сработал — цикл вечный"
  assert_contains "в сообщении есть лимит и последний статус" "не стал healthy" "$out"
  assert_contains "упоминание последнего статуса" "none" "$out"

  out="$(DOCKER_INSPECT_FAIL=1 timeout 20 bash -c 'wait_healthy kaufman-bot-db' 2>&1)"; rc=$?
  assert_rc "контейнер не существует → падает сразу" 1 "$rc"
  assert_contains "объяснение, куда смотреть" "docker compose logs" "$out"

  out="$(DOCKER_HEALTH_STATUS=exited timeout 20 bash -c 'wait_healthy kaufman-bot-db' 2>&1)"; rc=$?
  assert_rc "контейнер завершился → падает сразу" 1 "$rc"

  out="$(DOCKER_HEALTH_STATUS=no-healthcheck timeout 20 bash -c 'wait_healthy kaufman-bot-db' 2>&1)"; rc=$?
  assert_rc "контейнер без healthcheck → не ждём вечно" 0 "$rc"
  assert_contains "это объяснено в выводе" "без healthcheck" "$out"

  # «none» несколько проверок, потом «healthy»: ожидание конечно, но успех засчитан
  out="$(DOCKER_HEALTH_SEQUENCE='none starting healthy' DOCKER_SEQ_POS="$RUN_TMP/docker-seq.pos" timeout 20 bash -c 'wait_healthy kaufman-bot-db' 2>&1)"; rc=$?
  assert_rc "здоровье появляется со второй-третьей проверки" 0 "$rc"
  assert_call "опрос шёл несколько раз" "docker inspect"
  kill_mock_state
fi

# ── 2. start-dev.sh / start-prod.sh против двойников ─────────────────────────
if group "start-скрипты: оркестрация"; then
  use_mocks
  SB="$RUN_TMP/start"; mkdir -p "$SB/backend" "$SB/frontend"
  printf 'DATABASE_URL=postgresql://x\n' > "$SB/backend/.env"
  printf 'root\n' > "$SB/ecosystem.config.cjs"
  printf 'root\n' > "$SB/ecosystem-prod.config.cjs"
  printf 'x\n' > "$SB/docker-compose.yml"

  # адрес туннеля в песочнице недоступен (двойник tuna отдаёт пустой список) —
  # ожидание обязано быть конечным, поэтому попытки урезаны до одной
  ( cd "$SB" && HEALTH_WAIT_TRIES=3 HEALTH_WAIT_INTERVAL=0 DOCKER_HEALTH_STATUS=healthy \
      DEV_TUNNEL_WAIT_TRIES=1 DEV_TUNNEL_WAIT_INTERVAL=0 TUNA_TUNNELS='' \
      timeout 60 bash "$OPS/start-dev.sh" ) > "$RUN_TMP/start-dev.log" 2>&1; rc=$?
  assert_rc "start-dev проходит весь путь на моках" 0 "$rc"
  assert_call "поднята инфраструктура" "docker compose up -d"
  assert_call "миграции применены" "prisma migrate deploy"
  assert_call "pm2 стартовал с dev-конфигом" "ecosystem.config.cjs"
  assert_contains "в конце — сообщение об успехе" "dev environment is running" "$(cat "$RUN_TMP/start-dev.log")"
  assert_contains "нет адреса — сказано, где смотреть" "pm2 logs kaufman-bot-backend" "$(cat "$RUN_TMP/start-dev.log")"
  # снимок туннелей обязан предшествовать старту: иначе адрес прошлого процесса
  # будет принят за новый и окажется мёртвым сайтом
  snap_line="$(grep -n 'tuna tunnel list' "$CALLS_LOG" | head -1 | cut -d: -f1)"
  pm2_line="$(grep -n 'pm2 start ./ecosystem.config.cjs' "$CALLS_LOG" | head -1 | cut -d: -f1)"
  if [ -n "$snap_line" ] && [ -n "$pm2_line" ] && [ "$snap_line" -lt "$pm2_line" ]; then
    case_pass "снимок туннелей берётся до pm2 start"
  else
    case_fail "снимок туннелей берётся до pm2 start" "порядок: snapshot=$snap_line pm2=$pm2_line"
  fi

  reset_calls
  ( cd "$SB" && HEALTH_WAIT_TRIES=3 HEALTH_WAIT_INTERVAL=0 DOCKER_INSPECT_FAIL=1 \
      DEV_TUNNEL_WAIT_TRIES=1 DEV_TUNNEL_WAIT_INTERVAL=0 \
      timeout 30 bash "$OPS/start-dev.sh" ) > "$RUN_TMP/start-dev-bad.log" 2>&1; rc=$?
  assert_rc "старт падает, если БД не поднялась" 1 "$rc"
  [ "$rc" = 124 ] && case_fail "нет бесконечного ожидания" "таймаут 30s — скрипт висит"
  assert_not_contains "миграции не запускались после отказа health" "prisma migrate" "$(cat "$CALLS_LOG")"
  assert_contains "в выводе причина" "недоступен" "$(cat "$RUN_TMP/start-dev-bad.log")"

  reset_calls
  ( cd "$SB" && HEALTH_WAIT_TRIES=3 HEALTH_WAIT_INTERVAL=0 DOCKER_HEALTH_STATUS=healthy \
      timeout 60 bash "$OPS/start-prod.sh" ) > "$RUN_TMP/start-prod.log" 2>&1; rc=$?
  assert_rc "start-prod проходит путь на моках" 0 "$rc"
  assert_call "npm run build вызывался" "npm run build"
  assert_eq "собран frontend" "yes" "$([ -f "$SB/frontend/.mock-build" ] && echo yes || echo no)"
  assert_eq "собран backend" "yes" "$([ -f "$SB/backend/.mock-build" ] && echo yes || echo no)"
  # сборка обязана предшествовать подъёму инфраструктуры и pm2
  build_line="$(grep -n 'npm run build' "$CALLS_LOG" | head -1 | cut -d: -f1)"
  up_line="$(grep -n 'docker compose up -d' "$CALLS_LOG" | tail -1 | cut -d: -f1)"
  if [ -n "$build_line" ] && [ -n "$up_line" ] && [ "$build_line" -lt "$up_line" ]; then
    case_pass "сборка выполняется до docker compose up"
  else
    case_fail "сборка выполняется до docker compose up" "порядок: build=$build_line up=$up_line"
  fi
  assert_call "pm2 стартовал с prod-конфигом" "ecosystem-prod.config.cjs"
  kill_mock_state
fi

# ── 3. scripts/dev-tunnel-access.sh: адрес туннеля в консоли запуска ──────────
if group "dev-tunnel-access: адрес tuna в консоли start-dev"; then
  use_mocks
  # shellcheck source=../../scripts/dev-tunnel-access.sh
  . "$OPS/scripts/dev-tunnel-access.sh"
  SB="$RUN_TMP/tunnel"; mkdir -p "$SB/backend"
  printf 'DATABASE_URL=postgresql://x\n' > "$SB/backend/.env"
  # функции экспортируются, чтобы каждый вызов шёл под timeout — это и есть
  # доказательство конечности ожидания адреса
  export -f show_dev_tunnel_access dev_tunnel_port dev_tunnel_env_value \
    dev_tunnel_explicit_base dev_tunnel_live_urls
  # реальный backend/.env, реальный tuna и переменные хозяина в кейсы не просачиваются
  export DEV_TUNNEL_WAIT_INTERVAL=0 DEV_TUNNEL_PORT='' TELEGRAM_WEBHOOK_BASE_URL='' DEV_TUNNEL_BEFORE=''
  run_access() { # <назначения env…> — вывод show_dev_tunnel_access с таймером
    ( cd "$SB" && env "$@" timeout 20 bash -c 'show_dev_tunnel_access' ) 2>&1
  }

  out="$(run_access TUNA_TUNNELS='https://fresh-2-2-2-2.a.2na.am' DEV_TUNNEL_WAIT_TRIES=3)"; rc=$?
  assert_rc "активный туннель → без падения" 0 "$rc"
  [ "$rc" = 124 ] && case_fail "ожидание ограничено по времени" "timeout 20 сработал — цикл вечный"
  assert_contains "адрес напечатан" "Tunnel:    https://fresh-2-2-2-2.a.2na.am" "$out"
  assert_contains "сказан путь telegram webhook" "/api/telegram/webhook/<botId>" "$out"
  assert_call "адрес прочитан из JSON-вывода tuna" "tuna tunnel list --json"

  out="$(run_access TUNA_TUNNELS='https://stale-1-1-1-1.a.2na.am' \
      DEV_TUNNEL_BEFORE='https://stale-1-1-1-1.a.2na.am' DEV_TUNNEL_WAIT_TRIES=3)"; rc=$?
  assert_rc "старый адрес не ждём вечно" 0 "$rc"
  [ "$rc" = 124 ] && case_fail "ожидание ограничено по времени" "timeout 20 сработал — цикл вечный"
  assert_not_contains "адрес прошлого tuna не выдаётся за новый" "stale-1-1-1-1" "$out"
  assert_contains "сказано, где смотреть адрес" "pm2 logs kaufman-bot-backend" "$out"

  out="$(run_access TUNA_TUNNELS='https://other-3-3-3-3.a.2na.am@3000' DEV_TUNNEL_WAIT_TRIES=2)"
  assert_not_contains "туннель на чужой порт не подходит" "other-3-3-3-3" "$out"

  out="$(run_access TUNA_TUNNELS='https://dead-4-4-4-4.a.2na.am' TUNA_TUNNEL_ACTIVE=0 DEV_TUNNEL_WAIT_TRIES=2)"
  assert_not_contains "неактивный туннель не выдаётся" "dead-4-4-4-4" "$out"

  printf 'DATABASE_URL=postgresql://x\nDEV_TUNNEL_PORT=4300\n' > "$SB/backend/.env"
  out="$(run_access TUNA_TUNNELS='https://on4300-5-5-5-5.a.2na.am@4300' DEV_TUNNEL_WAIT_TRIES=2)"
  assert_contains "цель берётся из DEV_TUNNEL_PORT из backend/.env" "on4300-5-5-5-5" "$out"
  printf 'DATABASE_URL=postgresql://x\n' > "$SB/backend/.env"

  out="$(run_access TUNA_LIST_FAIL=1 DEV_TUNNEL_WAIT_TRIES=2)"; rc=$?
  assert_rc "tuna без сессии не валит запуск dev" 0 "$rc"
  assert_not_contains "при отказе CLI адреса нет" "Tunnel:    https://" "$out"

  printf 'DATABASE_URL=postgresql://x\nTELEGRAM_WEBHOOK_BASE_URL="https://manual.example.test"\n' > "$SB/backend/.env"
  reset_calls
  out="$(run_access DEV_TUNNEL_WAIT_TRIES=2)"; rc=$?
  assert_rc "явный базовый URL — успех" 0 "$rc"
  assert_contains "адрес взят из TELEGRAM_WEBHOOK_BASE_URL" "manual.example.test" "$out"
  assert_contains "источник указан" "TELEGRAM_WEBHOOK_BASE_URL" "$out"
  assert_no_call "при явном адресе tuna не опрашивается" "tuna tunnel list"

  printf 'DATABASE_URL=postgresql://x\n#TELEGRAM_WEBHOOK_BASE_URL=https://old.example.test\n' > "$SB/backend/.env"
  out="$(run_access TUNA_TUNNELS='https://fresh2-6-6-6-6.a.2na.am' DEV_TUNNEL_WAIT_TRIES=3)"; rc=$?
  assert_rc "закомментированный базовый URL не ломает запуск" 0 "$rc"
  assert_not_contains "закомментированный адрес не перебивает туннель" "old.example.test" "$out"
  assert_contains "ожидается живой адрес tuna" "fresh2-6-6-6-6" "$out"
  kill_mock_state
fi

# ── 4. stop-скрипты ──────────────────────────────────────────────────────────
if group "stop-скрипты: очерёдность очистки"; then
  use_mocks
  SB="$RUN_TMP/stop"; mkdir -p "$SB"
  ( cd "$SB" && timeout 60 bash "$OPS/stop-dev.sh" ) > "$RUN_TMP/stop-dev.log" 2>&1; rc=$?
  assert_rc "stop-dev завершается успешно" 0 "$rc"
  assert_call "pm2 удалён" "pm2 delete all"
  assert_call "инфраструктура выключена" "docker compose down"
  # порядок важен: pm2 до docker compose down, иначе приложение ловит потерю БД на shutdown
  pm2_line="$(grep -n 'pm2 delete all' "$CALLS_LOG" | head -1 | cut -d: -f1)"
  down_line="$(grep -n 'docker compose down' "$CALLS_LOG" | head -1 | cut -d: -f1)"
  if [ -n "$pm2_line" ] && [ -n "$down_line" ] && [ "$pm2_line" -lt "$down_line" ]; then
    case_pass "pm2 останавливается раньше docker compose down"
  else
    case_fail "pm2 останавливается раньше docker compose down" "порядок вызовов: $(tr '\n' ' ' < "$CALLS_LOG")"
  fi

  reset_calls
  ( cd "$SB" && timeout 60 bash "$OPS/stop-prod.sh" ) > "$RUN_TMP/stop-prod.log" 2>&1; rc=$?
  assert_rc "stop-prod завершается успешно" 0 "$rc"
  assert_call "прод-остановка тоже чистит pm2" "pm2 delete all"
  kill_mock_state
fi

# ── 5. .husky/pre-commit ─────────────────────────────────────────────────────
if group "pre-commit: изоляция staged-файлов"; then
  # песочный репозиторий с двойником prettier
  SB="$RUN_TMP/hook"; rm -rf "$SB"; mkdir -p "$SB/backend/src" "$SB/backend/node_modules/.bin" "$SB/frontend/src"
  git -C "$SB" init -q
  git -C "$SB" config user.email t@example.com
  git -C "$SB" config user.name Tester
  git -C "$SB" config commit.gpgsign false
  printf '{ "singleQuote": true }\n' > "$SB/backend/.prettierrc"
  printf '{"name":"backend","version":"1.0.0"}\n' > "$SB/backend/package.json"
  printf '{"name":"frontend","version":"1.0.0"}\n' > "$SB/frontend/package.json"
  cat > "$SB/backend/node_modules/.bin/prettier" <<'EOS'
#!/usr/bin/env bash
# двойник prettier: печатает аргументы и «форматирует» файлы (добавляет маркер)
printf 'prettier %s\n' "$*" >> "${CALLS_LOG:-/dev/null}"
if [ "FAIL" = "${PRETTIER_MODE:-}" ]; then
  echo "prettier: mock failure" >&2
  exit 2
fi
shift 3 # --write --ignore-existing --
for f in "$@"; do [ -f "$f" ] && printf '// formatted\n' >> "$f"; done
EOS
  chmod +x "$SB/backend/node_modules/.bin/prettier"
  printf 'const a = 1\n' > "$SB/backend/src/kept.ts"
  printf 'const b = 1\n' > "$SB/backend/src/other.ts"
  printf 'const c = 1\n' > "$SB/backend/src/space file.ts"
  printf 'x\n' > "$SB/frontend/src/app.ts"
  git -C "$SB" add -A
  git -C "$SB" commit -qm init

  # husky вызывает хук как `sh -e "$s"`, а не через shebang, поэтому тестируем именно под sh:
  # bash-конструкции (массивы, process substitution, `set -o pipefail`) здесь бы прошли зря.
  run_hook() { ( cd "$1" && timeout 60 sh -e "$OPS/.husky/pre-commit" ); }

  # (а) обычный кейс: один staged-файл, второй изменён, но не staged
  printf 'const a = 2\n' > "$SB/backend/src/kept.ts"
  printf 'const b = 2\n' > "$SB/backend/src/other.ts"
  git -C "$SB" add backend/src/kept.ts
  reset_calls
  out="$(run_hook "$SB" 2>&1)"; rc=$?
  assert_rc "хук зелёный при живом prettier" 0 "$rc"
  assert_call "prettier вызван один раз" "prettier --write"
  assert_contains "format применяется к staged-файлу" "src/kept.ts" "$(cat "$CALLS_LOG")"
  assert_not_contains "untracked-изменение other.ts не ушло в prettier батчем" "other.ts" "$(cat "$CALLS_LOG")"
  staged_now="$(git -C "$SB" diff --cached --name-only | tr '\n' ' ')"
  assert_contains "staged остался тот же файл" "backend/src/kept.ts" "$staged_now"
  assert_not_contains "нестейдженное изменение НЕ попало в индекс" "other.ts" "$staged_now"
  assert_contains "в индексе лежит отформатированное содержимое" "// formatted" "$(git -C "$SB" diff --cached | tr '\n' ' ')"

  # (б) путь с пробелом разбирается, а не лопается
  printf 'const c = 2\n' > "$SB/backend/src/space file.ts"
  git -C "$SB" add "backend/src/space file.ts"
  reset_calls
  out="$(run_hook "$SB" 2>&1)"; rc=$?
  assert_rc "путь с пробелом не ломает хук" 0 "$rc"
  assert_call "prettier получил файл с пробелом" "space file.ts" "$(cat "$CALLS_LOG")"

  # (в) падение prettier обязано валить коммит
  git -C "$SB" commit -qm wip-fail
  printf 'const a = 3\n' > "$SB/backend/src/kept.ts"
  git -C "$SB" add backend/src/kept.ts
  out="$(PRETTIER_MODE=FAIL run_hook "$SB" 2>&1)"; rc=$?
  assert_ne_zero "упавший prettier блокирует коммит" "$rc"
  assert_contains "в выводе есть имя упавшей команды" "mock failure" "$out"
  assert_not_contains "хук не делает вид, что форматирование удалось" "formatting completed" "$out"

  # (г) удалённый staged-файл не передаётся форматтеру
  git -C "$SB" rm -qf backend/src/other.ts
  reset_calls
  out="$(run_hook "$SB" 2>&1)"; rc=$?
  assert_rc "удаление файла не ломает хук" 0 "$rc"
  assert_not_contains "удалённый файл не ушёл prettier" "other.ts" "$(cat "$CALLS_LOG")"

  # (д) frontend без prettier/конфига пропускается (никакого npx в не-TTY)
  printf 'const d = 1\n' > "$SB/frontend/src/app.ts"
  git -C "$SB" add frontend/src/app.ts
  reset_calls
  out="$(run_hook "$SB" 2>&1)"; rc=$?
  assert_rc "хук зелёный, когда во frontend нет prettier" 0 "$rc"
  assert_contains "пропуск объяснён в выводе" "skip frontend" "$out"
  assert_no_call "npx не вызывался (иначе промпт в не-TTY)" "npx"

  # (е) запуск из подкаталога репозитория
  git -C "$SB" commit -qm wip
  printf 'const a = 4\n' > "$SB/backend/src/kept.ts"
  git -C "$SB" add backend/src/kept.ts
  reset_calls
  out="$( cd "$SB/backend/src" && timeout 60 sh -e "$OPS/.husky/pre-commit" 2>&1 )"; rc=$?
  assert_rc "хук работает из подкаталога" 0 "$rc"
  assert_call "файл найден относительно корня репо" "src/kept.ts" "$(cat "$CALLS_LOG")"

  # (ж) пустой индекс — ничего не делаем
  git -C "$SB" commit -qm wip2
  reset_calls
  out="$(run_hook "$SB" 2>&1)"; rc=$?
  assert_rc "без staged-файлов хук не падает" 0 "$rc"
  assert_no_call "prettier не вызывался на пустом индексе" "prettier"
fi

# ── 6. консистентность npm-скриптов, на которые опирается пайплайн ───────────
if group "package.json: ссылки на скрипты существуют"; then
  check_ref() { # <префикс-каталог> <скрипт>
    local dir="$1" script="$2"
    if grep -q "\"$script\":" "$OPS/$dir/package.json"; then
      case_pass "$dir/package.json содержит скрипт $script"
    else
      case_fail "$dir/package.json содержит скрипт $script" \
        "root format ссылается на отсутствующий скрипт — npm run format падал после backend"
    fi
  }
  # корневой format вызывает `npm run <script> --prefix <dir>`; отсутствующий скрипт
  # роняет команду молча для того, кто её не читал целиком
  while read -r dir script; do
    [ -n "$dir" ] || continue
    check_ref "$dir" "$script"
  done < <(PKG_ROOT="$OPS" python3 - <<'PY'
import json, os, re
scripts = json.load(open(os.path.join(os.environ['PKG_ROOT'], 'package.json')))['scripts']
for body in scripts.values():
    for m in re.finditer(r'npm run ([a-zA-Z0-9:_-]+)\s+--prefix\s+([a-zA-Z0-9/_.-]+)', body):
        print(m.group(2), m.group(1))
PY
)
fi

printf '\nитог\n PASS: %s, FAIL: %s\n' "$PASS" "$FAIL"
[ "$FAIL" = 0 ]
