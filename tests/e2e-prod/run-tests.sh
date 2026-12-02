#!/usr/bin/env bash
# Тесты bash-логики .github/workflows/e2e-prod.yml.
#
# Харнесс tests/openspec-qoder переиспользуется целиком: run-блоки извлекаются из YAML
# (extract-steps.sh) и исполняются в песочнице — локальный голый git-репозиторий вместо
# origin, HOME-песочница, двойники curl/sleep/ss/npm/npx/docker. Сеть не тратится,
# `git fetch --depth=1` ходит в репозиторий на диске.
#
# Класс проверяемых дефектов — «тихо зелёный / тихо виснет / тихо не там»: подстановка
# `${{ inputs.* }}` прямо в текст shell (имя ветки превращается в код), ожидание backend
# без лимита попыток, диагностика, красящая джоб из-за отсутствующих утилит, и шаги,
# выполняющиеся не в своём working-directory.
#
#   usage: bash tests/e2e-prod/run-tests.sh [--filter <подстрока группы>] [--keep]
set -uo pipefail

FILTER=''
KEEP=0
while [ $# -gt 0 ]; do
  case "$1" in
    --filter) FILTER="${2-}"; shift 2 ;;
    --keep) KEEP=1; shift ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) echo "неизвестный аргумент: $1" >&2; exit 2 ;;
  esac
done

for t in git tar grep awk sed find timeout; do
  command -v "$t" > /dev/null || { echo "нужен $t в PATH" >&2; exit 2; }
done

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
HERE="$ROOT/tests/e2e-prod"
# реальный HOME нужен после песочниц: git отказывается работать, если cwd удалён
REAL_HOME="$HOME"
BASE_TMP="${TMPDIR:-$ROOT/tmp}"
mkdir -p "$BASE_TMP"
RUN_TMP="$(mktemp -d "$BASE_TMP/eprun.XXXXXX")"
export WORK_DIR="$RUN_TMP/steps" TMPDIR="$RUN_TMP"
export CTX_DIR="$RUN_TMP/ctx" SET_EXPRS="$RUN_TMP/set-exprs.txt"
mkdir -p "$WORK_DIR" "$CTX_DIR"
: > "$SET_EXPRS"
: > "$WORK_DIR/covered.txt"

cleanup() {
  if [ "$KEEP" = 1 ]; then echo "песочница сохранена: $RUN_TMP"; else rm -rf "$RUN_TMP"; fi
}
trap cleanup EXIT

bash "$ROOT/tests/openspec-qoder/extract-steps.sh" "${WF_FILE:-$ROOT/.github/workflows/e2e-prod.yml}" "$WORK_DIR" \
  || { echo "экстрактор упал" >&2; exit 2; }
# shellcheck source=../openspec-qoder/lib.sh
. "$ROOT/tests/openspec-qoder/lib.sh"
# свои двойники первыми: curl/sleep/ss/npm/npx/docker; остальное добирается из соседних контуров
MOCKS="$HERE/mocks/bin:$ROOT/tests/openspec-qoder/mocks/bin:$ROOT/tests/ops-scripts/mocks/bin"
# раннер зовёт run: как `bash --noprofile --norc -e -o pipefail` — повторяем те же флаги
export STEP_SHELL_OPTS='-e -o pipefail'

group() { GROUP="$1"; [ -z "$FILTER" ] || case "$GROUP" in *"$FILTER"*) : ;; *) return 1 ;; esac; hdr "$GROUP"; return 0; }
setctx() { while [ $# -gt 1 ]; do ctxset "$1" "$2"; shift 2; done; }
reset_calls() { : > "$CALLS_LOG"; }
count_calls() { local n; n="$(grep -c "^$1 " "$CALLS_LOG" 2>/dev/null)"; printf '%s' "${n:-0}"; }
assert_ne_zero() { # <что> <rc>
  if [ "$2" != 0 ]; then case_pass "$1 (rc=$2)"; else case_fail "$1" "ожидал ненулевой rc, получил 0"; fi
}
assert_absent() { # <что> <путь>
  if [ -e "$2" ]; then case_fail "$1" "путь существует: $2"; else case_pass "$1"; fi
}

# ── 1. совпадение харнесса с окружением раннера ───────────────────────────────
# Если экстрактор потеряет шаг или его working-directory, остальные группы начнут
# проверять «не тот» код и молча позеленеют, поэтому сначала проверяем харнесс.
if group "харнесс: все run-блоки и working-directory извлечены"; then
  for wf in ci.yml e2e-prod.yml openspec-qoder.yml openspec-qoder-tests.yml; do
    d="$RUN_TMP/ex-$wf"
    bash "$ROOT/tests/openspec-qoder/extract-steps.sh" "$ROOT/.github/workflows/$wf" "$d" > /dev/null
    want="$(grep -cE '^        run:' "$ROOT/.github/workflows/$wf")"
    have="$(find "$d" -name '*.sh' | wc -l | tr -d ' ')"
    assert_eq "$wf: извлечён каждый run-блок" "$want" "$have"
    # tripwire: значение контекста не должно попадать в текст shell (см. pitfalls.md
    # «actions-inline-context-shell») — только в env:/with:/if:
    inline="$(grep -l 'EXPR_' "$d"/*/*.sh 2> /dev/null | wc -l | tr -d ' ')"
    assert_eq "$wf: подстановки контекста вынесены из run-блоков в env" "0" "$inline"
  done
  assert_eq "e2e-prod: шаг установки зависимостей объявлен в backend/" "backend" \
    "$(awk -F'\t' 'index($4, "Install backend dependencies") { print $8; exit }' "$WORK_DIR/MANIFEST")"
  assert_eq "e2e-prod: шаг наложения frontend/ работает в корне" "" \
    "$(awk -F'\t' 'index($4, "Overlay frontend") { print $8; exit }' "$WORK_DIR/MANIFEST")"
  assert_eq "ci.yml: defaults.run.working-directory доезжает до шагов джоба" "backend" \
    "$(awk -F'\t' '$2 == "backend" && index($4, "Unit tests") { print $8; exit }' "$RUN_TMP/ex-ci.yml/MANIFEST")"
  assert_eq "ci.yml: джоб без defaults остаётся в корне репозитория" "" \
    "$(awk -F'\t' '$2 == "ops-scripts" && index($4, "Run bash suite") { print $8; exit }' "$RUN_TMP/ex-ci.yml/MANIFEST")"
fi

# ── 2. накладывание frontend/ из другого ref ──────────────────────────────────
if group "overlay frontend/: выбор ref и безопасная подстановка"; then
  new_sandbox
  git -C "$SBX_REPO" checkout -q -b fe-good
  printf 'from-branch\n' > "$SBX_REPO/frontend/main.ts"
  printf 'brand new\n' > "$SBX_REPO/frontend/brand-new.ts"
  git -C "$SBX_REPO" add -A > /dev/null && git -C "$SBX_REPO" commit -qm fe
  git -C "$SBX_REPO" push -q origin fe-good
  git -C "$SBX_REPO" checkout -q -b no-frontend main
  git -C "$SBX_REPO" rm -qr frontend
  git -C "$SBX_REPO" commit -qm "no frontend dir"
  git -C "$SBX_REPO" push -q origin no-frontend
  git -C "$SBX_REPO" checkout -q main
  git -C "$SBX_REPO" tag v-fe fe-good
  git -C "$SBX_REPO" push -q origin v-fe
  # состояние рабочего дерева, которое обязано быть перезатёрто наложением
  printf 'local-wip\n' > "$SBX_REPO/frontend/main.ts"
  printf 'stray\n' > "$SBX_REPO/frontend/stray.ts"

  STEP_TIMEOUT=60
  setctx "inputs.backend_branch" main "inputs.frontend_branch" fe-good
  run_step e2e-prod "Overlay frontend"
  assert_rc "накладывание ветки завершается успешно" 0 "$STEP_RC"
  assert_eq "frontend/main.ts взят из fe-good, локальная правка стёрта" "from-branch" "$(cat "$SBX_REPO/frontend/main.ts")"
  assert_path_exists "новый файл ветки наложен" "$SBX_REPO/frontend/brand-new.ts"
  assert_absent "файл, которого нет в ref, удалён из frontend/" "$SBX_REPO/frontend/stray.ts"
  assert_eq "backend/ не затронут" "x" "$(cat "$SBX_REPO/backend/main.ts")"
  assert_absent "в frontend/ не появилось вложенного .git (иначе submodule-обход)" "$SBX_REPO/frontend/.git"
  assert_file_contains "в step summary есть заголовок" "## E2E Prod" "$LAST_SUMMARY"
  assert_file_contains "summary: frontend подписан веткой" "fe-good" "$LAST_SUMMARY"
  assert_file_contains "summary: backend подписан веткой" "main" "$LAST_SUMMARY"

  # тег вместо ветки: вторая ветка fetch-а обязана сработать
  printf 'local-wip2\n' > "$SBX_REPO/frontend/main.ts"
  setctx "inputs.backend_branch" main "inputs.frontend_branch" v-fe
  run_step e2e-prod "Overlay frontend"
  assert_rc "ref может быть тегом" 0 "$STEP_RC"
  assert_eq "содержимое взято из тега" "from-branch" "$(cat "$SBX_REPO/frontend/main.ts")"

  # несуществующий ref: проверка обязана предшествовать rm -rf frontend
  printf 'keep-me\n' > "$SBX_REPO/frontend/main.ts"
  setctx "inputs.backend_branch" main "inputs.frontend_branch" no-such-ref
  run_step e2e-prod "Overlay frontend"
  assert_rc "несуществующий ref валит шаг, а не даёт пустой frontend/" 1 "$STEP_RC"
  assert_contains "ошибка оформлена аннотацией" "is not found in the repository" "$STEP_OUT"
  assert_eq "frontend/ не уничтожен при неудачном ref" "keep-me" "$(cat "$SBX_REPO/frontend/main.ts")"

  # ref без frontend/
  setctx "inputs.backend_branch" main "inputs.frontend_branch" no-frontend
  run_step e2e-prod "Overlay frontend"
  assert_rc "ref без frontend/ валит шаг" 1 "$STEP_RC"
  assert_contains "причина отделена от «ref не найден»" "does not contain frontend/" "$STEP_OUT"
  assert_eq "и здесь рабочее дерево цело" "keep-me" "$(cat "$SBX_REPO/frontend/main.ts")"

  # имя ветки не должно исполняться как shell-код
  payload=$'evil\'; touch '"$SBX"'/pwned; #'
  setctx "inputs.backend_branch" main "inputs.frontend_branch" "$payload"
  run_step e2e-prod "Overlay frontend"
  assert_ne_zero "вредоносное имя ветки не приводит к успеху" "$STEP_RC"
  assert_absent 'подстановка ${{ }} в текст run не исполняется как shell-код' "$SBX/pwned"
  assert_eq "и рабочее дерево снова цело" "keep-me" "$(cat "$SBX_REPO/frontend/main.ts")"
  kill_sandbox
fi

# ── 3. установка, сборка и запуск: правильный каталог ─────────────────────────
if group "npm/npx-шаги: выполнение в working-directory"; then
  new_sandbox
  STEP_TIMEOUT=60

  reset_calls
  run_step e2e-prod "Install backend dependencies"
  assert_rc "npm ci backend проходит" 0 "$STEP_RC"
  assert_call "backend-зависимости ставятся в backend/" "npm ci @backend"
  assert_no_call "и не в корне репозитория" "npm ci @repo"

  reset_calls
  run_step e2e-prod "Install frontend dependencies"
  assert_call "frontend-зависимости ставятся в frontend/" "npm ci @frontend"

  reset_calls
  run_step e2e-prod "Generate Prisma client"
  assert_call "генерация Prisma идёт в backend/" "npm run generate:prisma @backend"

  reset_calls
  run_step e2e-prod "Start production stack"
  assert_call "стек поднимается из корня" "npm run start:prod @repo"

  reset_calls
  run_step e2e-prod "Install Playwright browser"
  assert_call "браузер ставится в frontend/" "playwright install --with-deps chromium @frontend"

  reset_calls
  run_step e2e-prod "Backend e2e"
  assert_call "backend-e2e идёт в backend/" "npm run test:e2e @backend"

  reset_calls
  run_step e2e-prod "Frontend e2e"
  assert_call "frontend-e2e идёт в frontend/" "npm run test:e2e @frontend"

  # continue-on-error у этих шагов стоит не зря: падение npm — ненулевой rc шага
  reset_calls
  run_step e2e-prod "Backend e2e" NPM_MODE=fail
  assert_ne_zero "упавший npm даёт ненулевой rc (его глотает continue-on-error, не шаг)" "$STEP_RC"

  reset_calls
  run_step e2e-prod "Stop production stack"
  assert_call "остановка из корня" "npm run stop:prod @repo"
  kill_sandbox
fi

# ── 4. prepare backend/.env ───────────────────────────────────────────────────
if group "backend/.env: создание без перезаписи"; then
  new_sandbox
  printf 'DATABASE_URL=postgresql://example\nBOT_TOKEN=example-secret\n' > "$SBX_REPO/backend/.env.example"
  run_step e2e-prod "Prepare backend"
  assert_rc ".env создаётся, когда его нет" 0 "$STEP_RC"
  assert_file_contains "в созданный .env попала строка из примера" "DATABASE_URL" "$SBX_REPO/backend/.env"

  printf 'DATABASE_URL=postgresql://override\n' > "$SBX_REPO/backend/.env"
  run_step e2e-prod "Prepare backend"
  assert_rc "повторный шаг не падает при существующем .env" 0 "$STEP_RC"
  assert_file_contains "отредактированный .env не перезатёрт примером" "override" "$SBX_REPO/backend/.env"
  assert_not_contains "секрет из примера не вернулся в .env" "example-secret" "$(cat "$SBX_REPO/backend/.env")"

  # если примера нет, шаг обязан упасть, а не оставить стек без конфигурации
  rm -f "$SBX_REPO/backend/.env" "$SBX_REPO/backend/.env.example"
  run_step e2e-prod "Prepare backend"
  assert_ne_zero "отсутствие backend/.env.example валит шаг" "$STEP_RC"
  kill_sandbox
fi

# ── 5. ожидание backend ───────────────────────────────────────────────────────
if group "wait for backend: конечно и честно падает"; then
  new_sandbox
  STEP_TIMEOUT=30
  CPOS="$RUN_TMP/curl.pos"

  rm -f "$CPOS"; reset_calls
  run_step e2e-prod "Wait for the backend" CURL_MODE=ok "CURL_POS=$CPOS"
  assert_rc "ответивший backend → зелёный шаг" 0 "$STEP_RC"
  assert_contains "в логе есть подтверждение" "Backend is up on :3000" "$STEP_OUT"
  assert_eq "опрос был ровно один" "1" "$(count_calls curl)"

  rm -f "$CPOS"; reset_calls
  run_step e2e-prod "Wait for the backend" CURL_MODE=after CURL_OK_AFTER=3 "CURL_POS=$CPOS"
  assert_rc "backend поднялся с третьей проверки" 0 "$STEP_RC"
  assert_eq "сделано три опроса" "3" "$(count_calls curl)"
  assert_eq "пауз между ними две" "2" "$(count_calls sleep)"

  rm -f "$CPOS"; reset_calls
  run_step e2e-prod "Wait for the backend" CURL_MODE=fail "CURL_POS=$CPOS"
  assert_rc "мёртвый backend → падение, а не зависание" 1 "$STEP_RC"
  assert_eq "ожидание ограничено 60 попытками" "60" "$(count_calls curl)"
  assert_contains "в аннотации назван лимит" "within 120s" "$STEP_OUT"
  assert_contains "указан путь health-эндпоинта" "/api/v1/health" "$STEP_OUT"
  kill_sandbox
fi

# ── 6. диагностика при падении ────────────────────────────────────────────────
if group "diagnostics: печатает всё и не красит джоб"; then
  new_sandbox
  printf 'DATABASE_URL=postgresql://u:p@h:5432/db\nBOT_TOKEN=super-secret-token\n' > "$SBX_REPO/backend/.env"
  STEP_TIMEOUT=60

  reset_calls
  run_step e2e-prod "Dump stack diagnostics" SS_MODE=listen
  assert_rc "диагностика зелёная при живых утилитах" 0 "$STEP_RC"
  assert_contains "есть секция pm2" "--- pm2 processes ---" "$STEP_OUT"
  assert_contains "есть секция compose" "docker compose ps" "$STEP_OUT"
  assert_contains "слушатель на :3000 найден" "0.0.0.0:3000" "$STEP_OUT"
  assert_call "логи compose собраны" "docker compose logs --tail 60"
  assert_not_contains "значения из .env не печатаются" "super-secret-token" "$STEP_OUT"
  assert_contains "ключи .env напечатаны" "BOT_TOKEN" "$STEP_OUT"

  # сломанные утилиты и пустой ss не должны уронить шаг диагностики
  reset_calls
  run_step e2e-prod "Dump stack diagnostics" NPX_MODE=fail DOCKER_MODE=fail SS_MODE=empty
  assert_rc "падение pm2/docker/ss не красит джоб" 0 "$STEP_RC"
  assert_contains "пустой порт объяснён" "nothing listening" "$STEP_OUT"
  kill_sandbox
fi

# ── 7. итог по упавшим наборам ────────────────────────────────────────────────
if group "fail-шаг: исход наборов попадает в аннотацию"; then
  new_sandbox
  setctx "steps.backend_e2e.outcome" failure "steps.frontend_e2e.outcome" success
  run_step e2e-prod "Fail when e2e suites failed"
  assert_rc "упавший набор красит джоб" 1 "$STEP_RC"
  assert_contains "в аннотации есть исход backend" "backend: failure" "$STEP_OUT"
  assert_contains "и исход frontend" "frontend: success" "$STEP_OUT"
  kill_sandbox
fi

# ── 8. шаги ссылаются на существующие npm-скрипты ─────────────────────────────
if group "npm-скрипты из workflow существуют в package.json"; then
  # ci.yml проверяется вместе с e2e-prod: его `npm run lint|build` — та же часть пайплайна,
  # а на раннере опечатка в имени скрипта роняет шаг с неочевидным «Missing script»
  CI_DIR="$RUN_TMP/ex-ci.yml"
  [ -f "$CI_DIR/MANIFEST" ] || bash "$ROOT/tests/openspec-qoder/extract-steps.sh" \
    "$ROOT/.github/workflows/ci.yml" "$CI_DIR" > /dev/null
  while IFS=$'\t' read -r script dir; do
    [ -n "$script" ] || continue
    pkg="$ROOT/${dir:+$dir/}package.json"
    if [ ! -f "$pkg" ]; then case_fail "каталог $dir имеет package.json" "нет $pkg"; continue; fi
    if NPM_SCRIPT="$script" NPM_PKG="$pkg" python3 -c \
        'import json,os,sys; s=json.load(open(os.environ["NPM_PKG"]))["scripts"]; sys.exit(0 if os.environ["NPM_SCRIPT"] in s else 1)' \
        2> /dev/null; then
      case_pass "${dir:-корень}: npm-скрипт $script объявлен"
    else
      case_fail "${dir:-корень}: npm-скрипт $script объявлен" "нет $script в $pkg"
    fi
  done < <(WORK_DIRS="$WORK_DIR $CI_DIR" python3 - <<'PY'
import os, re
seen = set()
for work in os.environ['WORK_DIRS'].split():
    man = os.path.join(work, 'MANIFEST')
    if not os.path.exists(man):
        continue
    for line in open(man):
        f = line.rstrip('\n').split('\t')
        if len(f) < 8:
            continue
        path = f[0] + '.sh'
        if not os.path.exists(path):
            continue
        wd = f[7]
        body = open(path).read()
        # две формы: `npm run X --prefix dir` и `npm run X` (каталог берётся из working-directory)
        for m in re.finditer(r'npm run ([A-Za-z0-9:_-]+)(?:\s+--prefix\s+([A-Za-z0-9_./-]+))?', body):
            key = (m.group(1), m.group(2) or wd)
            if key in seen:
                continue
            seen.add(key)
            print(key[0], key[1], sep='\t')
PY
  )
fi

# ── 9. файлы, на которые опирается пайплайн, на месте ────────────────────────
if group "run-блоки пайплайна: ссылочные файлы существуют"; then
  for p in .nvmrc backend/package-lock.json frontend/package-lock.json backend/.env.example \
           docker-compose.yml ecosystem.config.cjs ecosystem-prod.config.cjs \
           tests/openspec-qoder/run-tests.sh tests/openspec-qoder/mutation-check.sh \
           tests/ops-scripts/run-tests.sh tests/ops-scripts/mutation-check.sh \
           tests/e2e-prod/run-tests.sh tests/e2e-prod/mutation-check.sh; do
    if [ -e "$ROOT/$p" ]; then case_pass "$p на месте"; else
      case_fail "$p на месте" "нет $ROOT/$p — шаг упадёт на отсутствующем пути"
    fi
  done
  # каждая `bash <путь>.sh` из любого run-блока обязана вести к реальному файлу
  while read -r p; do
    [ -n "$p" ] || continue
    if [ -e "$ROOT/$p" ]; then case_pass "run: вызывает существующий $p"; else
      case_fail "run: вызывает существующий $p" "нет файла $p"
    fi
  done < <(grep -rhoE 'bash [A-Za-z0-9_./-]+\.sh' "$ROOT/.github/workflows/" | awk '{ print $2 }' | sort -u)
fi

printf '\nитог\n PASS: %s, FAIL: %s\n' "$PASS" "$FAIL"
[ "$FAIL" = 0 ]
