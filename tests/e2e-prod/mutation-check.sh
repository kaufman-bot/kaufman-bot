#!/usr/bin/env bash
# Мутационная проверка tests/e2e-prod/run-tests.sh.
#
# Возвращает по одному уже исправленные (или правдоподобные) дефекты e2e-prod.yml и
# требует, чтобы суита на них упала: подстановка `${{ }}` прямо в shell, ожидание backend
# без лимита попыток, `rm -rf frontend` до проверки ref, `set -e` на шаге диагностики и
# потеря working-directory у шага.
#
#   Запуск: bash tests/e2e-prod/mutation-check.sh
#   Выход: 0 — база зелёная и все мутанты убиты.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WF="$ROOT/.github/workflows/e2e-prod.yml"
TMP="${TMPDIR:-$ROOT/tmp}"
mkdir -p "$TMP"
WORK="$(mktemp -d "$TMP/e2e-mutation.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

MUT_NAMES=('inputs подставляется прямо в текст run (инъекция именем ветки)'
           'ожидание backend без лимита попыток (вечный цикл)'
           'frontend/ удаляется до проверки, что ref его содержит'
           'шаг диагностики идёт под set -e'
           'у шага установки зависимостей потерян working-directory')
MUT_GOOD=('          fe="$FRONTEND_REF"'
          'for _ in $(seq 1 60); do'
          '          if ! git ls-tree --name-only "${ref}" -- frontend | grep -qx frontend; then'
          '          set +e'
          '        working-directory: backend
        run: npm ci')
MUT_BAD=("          fe='\${{ inputs.frontend_branch }}'"
         'while :; do'
         '          rm -rf frontend
          if ! git ls-tree --name-only "${ref}" -- frontend | grep -qx frontend; then'
         '          set -e'
         '        run: npm ci')

prepare_base() { # <dst>
  mkdir -p "$1"
  cp "$WF" "$1/e2e-prod.yml"
}

apply_mut() { # <dst> <good> <bad>
  MUT_SRC="$1/e2e-prod.yml" MUT_GOOD="$2" MUT_BAD="$3" python3 - <<'PY'
import os, sys
p = os.environ['MUT_SRC']
src = open(p).read()
good, bad = os.environ['MUT_GOOD'], os.environ['MUT_BAD']
if src.count(good) != 1:
    sys.exit('контекст встречается %d раз (нужно 1): %s' % (src.count(good), good[:60]))
open(p, 'w').write(src.replace(good, bad, 1))
PY
}

run_suite() { # <mutant-dir> <лог>
  TMPDIR="$TMP" WF_FILE="$1/e2e-prod.yml" timeout 900 bash "$ROOT/tests/e2e-prod/run-tests.sh" >"$2" 2>&1
  printf '%s' "$(grep -cE '^[[:space:]]*✗' "$2")"
}

rc_total=0

echo "== база (воркфлоу без мутаций) =="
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
  if ! apply_mut "$dst" "${MUT_GOOD[$i]}" "${MUT_BAD[$i]}"; then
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
