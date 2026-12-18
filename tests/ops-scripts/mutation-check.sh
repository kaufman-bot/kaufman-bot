#!/usr/bin/env bash
# Мутационная проверка tests/ops-scripts/run-tests.sh.
#
# Возвращает по одному уже исправленному дефекту (вечное ожидание healthcheck,
# вечное ожидание адреса туннеля, выдача протухшего tuna-адреса за новый,
# `git add` всей директории, молчаливое игнорирование падения форматтера,
# ссылка на несуществующий npm-скрипт) и требует, чтобы суита на него упала.
#
#   Запуск: bash tests/ops-scripts/mutation-check.sh
#   Выход: 0 — база зелёная и все мутанты убиты.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TMP="${TMPDIR:-$ROOT/tmp}"
mkdir -p "$TMP"
WORK="$(mktemp -d "$TMP/ops-mutation.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

# файлы, которые копируются в скелет репозитория для прогона
FILES=(start-dev.sh start-prod.sh stop-dev.sh stop-prod.sh scripts/docker-health.sh
       scripts/dev-tunnel-access.sh .husky/pre-commit package.json backend/package.json
       frontend/package.json)

# мутации: <имя> <файл> <хороший блок> <плохой блок>
MUT_NAMES=('ожидание healthcheck без лимита (вечный цикл)'
           'ожидание адреса туннеля без лимита (вечный цикл)'
           'адрес прошлого tuna выдаётся как новый'
           'pre-commit стейджит всю директорию, а не staged-файлы'
           'pre-commit молча игнорирует падение prettier'
           'root format ссылается на удалённый npm-скрипт')
MUT_FILES=('scripts/docker-health.sh' 'scripts/dev-tunnel-access.sh'
           'scripts/dev-tunnel-access.sh' '.husky/pre-commit' '.husky/pre-commit'
           'frontend/package.json')
MUT_GOOD=('for ((i = 0; i < tries; i++)); do'
          'for ((i = 0; i < tries; i++)); do'
          'case "$known" in'
          'git add -- "${files[@]}"'
          'set -euo pipefail'
          '    "format": "prettier --write \"src/**/*.ts\" \"src/**/*.html\" \"src/**/*.css\"",')
MUT_BAD=('while :; do'
         'while :; do'
         'case "" in'
         'git add -- "$pkg/"'
         'set +e'
         '')

prepare_base() { # <dst>
  local dst="$1" f
  for f in "${FILES[@]}"; do
    mkdir -p "$dst/$(dirname "$f")"
    cp "$ROOT/$f" "$dst/$f"
  done
}

apply_mut() { # <dst> <файл> <good> <bad>
  MUT_SRC="$1/$2" MUT_GOOD="$3" MUT_BAD="$4" python3 - <<'PY'
import os, sys
p = os.environ['MUT_SRC']
src = open(p).read()
good, bad = os.environ['MUT_GOOD'], os.environ['MUT_BAD']
if src.count(good) != 1:
    sys.exit('контекст встречается %d раз (нужно 1): %s' % (src.count(good), good[:50]))
open(p, 'w').write(src.replace(good, bad, 1))
PY
}

run_suite() { # <ops-root> <лог>
  TMPDIR="$TMP" OPS_ROOT="$1" timeout 600 bash "$ROOT/tests/ops-scripts/run-tests.sh" >"$2" 2>&1
  printf '%s' "$(grep -cE '^[[:space:]]*✗' "$2")"
}

rc_total=0

echo "== база (копия скриптов без мутаций) =="
prepare_base "$WORK/base"
fails="$(run_suite "$WORK/base" "$WORK/base.log")"
tail -1 "$WORK/base.log" | sed 's/^/  /'
if [ "$fails" != "0" ]; then
  echo "  ✗ база не зелёная ($fails фейлов)"
  grep -E '^[[:space:]]*✗' "$WORK/base.log" | sed 's/^/    /'
  rc_total=1
else
  echo "  ✓ 0 фейлов"
fi

echo
echo "== мутанты (каждый должен быть убит) =="
i=0
while [ "$i" -lt "${#MUT_NAMES[@]}" ]; do
  dst="$WORK/m$i"
  prepare_base "$dst"
  if ! apply_mut "$dst" "${MUT_FILES[$i]}" "${MUT_GOOD[$i]}" "${MUT_BAD[$i]}"; then
    echo "  ✗ ${MUT_NAMES[$i]} — мутация не применена"
    rc_total=1
    i=$((i + 1))
    continue
  fi
  fails="$(run_suite "$dst" "$WORK/m$i.log")"
  if [ "$fails" -gt 0 ]; then
    echo "  ✓ убит ($fails фейлов): ${MUT_NAMES[$i]}"
  else
    echo "  ✗ ВЫЖИЛ: ${MUT_NAMES[$i]} — суита его не замечает"
    rc_total=1
  fi
  i=$((i + 1))
done

echo
if [ "$rc_total" -eq 0 ]; then
  echo "итог: все ${#MUT_NAMES[@]} мутаций убиты, база зелёная"
else
  echo "итог: есть непроверенные дефекты (см. ✗ выше)"
fi
exit "$rc_total"
