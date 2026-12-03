#!/usr/bin/env bash
# Мутационная проверка суиты tests/openspec-qoder/run-tests.sh.
#
# Зачем: зелёный прогон на актуальном воркфлоу не доказывает, что тесты что-то
# проверяют. Здесь каждый из ранее найденных дефектов возвращается по одному
# (mawk/gh/marker/потеря ввода агента), и суита обязана на него упасть.
# Мутант, который суита не поймала, = слепая зона тестов (равно «ложно-зелёный» пайплайн).
#
# Запуск: bash tests/openspec-qoder/mutation-check.sh
# Выход: 0 — базовый воркфлоу зелёный и все мутанты убиты; иначе 1.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WF="$ROOT/.github/workflows/openspec-qoder.yml"
TMP="${TMPDIR:-$ROOT/tmp}"
mkdir -p "$TMP"
WORK="$(mktemp -d "$TMP/mutation-check.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

# ── Мутации: имя | хороший блок | плохой блок ────────────────────────────────
# Разделитель строк в массиве — перевод строки; блоки задаются функциями-геттерами.
MUT_NAMES=()
MUT_GOOD=()
MUT_BAD=()

add_mut() { MUT_NAMES+=("$1"); MUT_GOOD+=("$2"); MUT_BAD+=("$3"); }

IND='          '

add_mut 'заголовок issue без схлопывания переводов строк' \
  "${IND}title=\"\$(gh api \"repos/\$REPO/issues/\$ISSUE\" --jq .title | tr '\\n\\r\\t' '   ' | sed -E 's/ {2,}/ /g; s/^ +//; s/ +\$//')\"" \
  "${IND}title=\"\$(gh api \"repos/\$REPO/issues/\$ISSUE\" --jq .title)\""

add_mut 'gh pr view вызван с несуществующим --head' \
  "${IND}if ! pr_url=\"\$(gh pr list --repo \"\$REPO\" --head \"openspec/\$CHANGE\" --state open --json url --jq '.[0].url')\" || [ -z \"\$pr_url\" ]; then
${IND}  echo \"::warning::открытого PR для openspec/\$CHANGE не найдено — в отчёте имя ветки вместо ссылки\"
${IND}  pr_url=\"ветка openspec/\$CHANGE (открытого PR нет)\"
${IND}fi" \
  "${IND}pr_url=\"\$(gh pr view --repo \"\$REPO\" --head \"openspec/\$CHANGE\" --json url --jq .url)\""

add_mut 'маркер чанжа распакован awk по пробелу (падает без пробела после :)' \
  "${IND}change=\"\$(jq -r .body <<<\"\$json\" | grep -oE \"\${CHANGE_MARKER}:[[:space:]]*[A-Za-z0-9._-]+\" | head -1 | sed -E 's/^[^:]+:[[:space:]]*//' || true)\"" \
  "${IND}change=\"\$(jq -r .body <<<\"\$json\" | grep -oE \"\${CHANGE_MARKER}:.*\" | head -1 | awk '{print \$2}')\""

add_mut 'второй output пишется с > вместо >> (затирает предыдущий ключ)' \
  "${IND}echo \"title=\$title\" >> \"\$GITHUB_OUTPUT\"" \
  "${IND}echo \"title=\$title\" > \"\$GITHUB_OUTPUT\""

# ── мутации регресса issue #3/#4 (потеря ввода агента) ───────────────────────
add_mut 'slug собирается без транслитерации (кириллица → issue-N)' \
  "${IND}slug=\"\$(printf '%s' \"\$title\" | translit | tr '[:upper:]' '[:lower:]' \\" \
  "${IND}slug=\"\$(printf '%s' \"\$title\" | tr '[:upper:]' '[:lower:]' \\"

add_mut 'промпт propose снова начинается со слэш-команды' \
  "${IND}Задача: подготовить OpenSpec-предложение (propose) по GitHub issue #\${{ github.event.issue.number }}: «\${{ steps.meta.outputs.title }}»." \
  "${IND}/opsx:propose \${{ steps.meta.outputs.title }} (GitHub issue #\${{ github.event.issue.number }})"

add_mut 'guard потерянного ввода отключён (шаблонный вопрос уходит хозяину)' \
  "${IND}  if printf '%s' \"\$qtext\" | grep -qE \"\$LOST_INPUT_RE\"; then
${IND}    # qtext в аннотацию не подставляем: переводы строки ломают синтаксис ::error::" \
  "${IND}  if false; then
${IND}    # qtext в аннотацию не подставляем: переводы строки ломают синтаксис ::error::"

add_mut 'константа LOST_INPUT_RE изъята из env воркфлоу' \
  "  LOST_INPUT_RE: 'What (specific )?change do you want to work on|Describe what you want to build or fix|[Ww]hich change (do you|shall|should)'" \
  "  # LOST_INPUT_RE: удалена (мутант)"

add_mut 'guard в command-джобе отключён (вопрос "какой чанж" уходит как штатный исход)' \
  "${IND}  if printf '%s' \"\$qtext\" | grep -qE \"\$LOST_INPUT_RE\"; then
${IND}    echo \"::error::ввод задачи не дошёл до агента: ответ шаблоном шага прояснения команды opsx\"" \
  "${IND}  if false; then
${IND}    echo \"::error::ввод задачи не дошёл до агента: ответ шаблоном шага прояснения команды opsx\""

add_mut 'reuse ветки без fetch (origin/$BR нет в shallow-клоне — живой rc 128)' \
  '            git fetch -q --no-tags origin "+refs/heads/$BR:refs/remotes/origin/$BR"' \
  '            :'

add_mut 'prompt update снова просит подтверждение (headless-гейт opsx)' \
  '            Подтверждение из шага «Confirm and apply» файла update.md тоже считается полученным: комментарий
            хозяина в issue — это утверждение правок, а не черновик. Применяй правки к файлам в рабочем
            дереве сразу, а перечень внесённого выведи последним сообщением; не заканчивай ответ просьбой
            написать «да» и не оставляй артефакты неотредактированными.' \
  '            Сначала покажи Proposed changes и дождись ответа хозяина.'

add_mut 'prompt не объявляет проект инициализированным (ветка init/store)' \
  '            файл целиком, затем выполни его шаги. Это явный запрос OpenSpec от хозяина репозитория;
            проект уже инициализирован (openspec/ в корне, store не используется) — ветку
            «спросить, как Proceed» не проходи, спрашивать про init/store не нужно.' \
  '            файл целиком, затем выполни его шаги. Это явный запрос OpenSpec от хозяина репозитория.'

add_mut 'staging в command-джобе снова whitelist (файл в корне теряется)' \
  "          git add -A -- . ':(exclude)opwork'" \
  "          git add -A -- openspec backend frontend docs README.md"

add_mut 'заглушка (empty content) не фильтруется в command-джобе' \
  '| tail -c 60000 | grep -vE "$EMPTY_ANSWER_RE" | grep -viE "$COMMIT_TYPE_LINE_RE" || true)"' \
  '| tail -c 60000 | grep -viE "$COMMIT_TYPE_LINE_RE" || true)"'

add_mut 'заглушка (empty content) не фильтруется в propose' \
  'qtext="$(agent_text | grep -vE "$EMPTY_ANSWER_RE" | grep -viE "$COMMIT_TYPE_LINE_RE" || true)"' \
  'qtext="$(agent_text | grep -viE "$COMMIT_TYPE_LINE_RE" || true)"'

add_mut 'бот-коммит update/apply снова с [skip ci] (мерж глушит архив)' \
  '          git commit -m "$ctype(openspec): $ROUTE #$ISSUE"' \
  '          git commit -m "$ctype(openspec): $ROUTE #$ISSUE [skip ci]"'

add_mut 'архивный коммит снова с [skip ci] (main остаётся без проверки)' \
  '          git commit -m "chore(openspec): archive $CHANGE"' \
  '          git commit -m "chore(openspec): archive $CHANGE [skip ci]"'

add_mut 'CLI-шаг архива теряет --json (сводка totals не собирается)' \
  '          out="$(openspec archive "$CHANGE" --yes --json)"' \
  '          out="$(openspec archive "$CHANGE" --yes)"'

add_mut 'сводка CLI-шага не пишется в GITHUB_OUTPUT (не доходит до отчёта issue)' \
  '          echo "summary=$summary" >> "$GITHUB_OUTPUT"' \
  '          : # summary не публикуется (мутант)'

add_mut 'guard propose снова считает смёрженные PR (issue #9: новый цикл блокирован)' \
  "          if gh pr list --repo \"\$REPO\" --head \"openspec/\$CHANGE\" --state open --json number --jq '.[0].number' | grep -q .; then" \
  "          if gh pr list --repo \"\$REPO\" --head \"openspec/\$CHANGE\" --state all --json number --jq '.[0].number' | grep -q .; then"

add_mut 'отчёт propose снова берёт любой PR ветки (ссылка на смёрженный)' \
  "          if ! pr_url=\"\$(gh pr list --repo \"\$REPO\" --head \"openspec/\$CHANGE\" --state open --json url --jq '.[0].url')\" || [ -z \"\$pr_url\" ]; then" \
  "          if ! pr_url=\"\$(gh pr list --repo \"\$REPO\" --head \"openspec/\$CHANGE\" --state all --json url --jq '.[0].url')\" || [ -z \"\$pr_url\" ]; then"

add_mut 'коммит propose снова с [skip ci]' \
  '            git commit -m "$ctype(openspec): propose $CHANGE (issue #${ISSUE})"' \
  '            git commit -m "$ctype(openspec): propose $CHANGE (issue #${ISSUE}) [skip ci]"'

# ── Тип итогового коммита (COMMIT-TYPE) ──────────────────────────────────────
add_mut 'propose игнорирует тип из ответа агента' \
  '            ctype="$(commit_type)"' \
  '            ctype="docs"'

add_mut 'allowlist типов изъят из env (в заголовок уходит любой текст агента)' \
  "  COMMIT_TYPES: 'feat fix refactor perf docs style test build ci chore revert'" \
  "  COMMIT_TYPES: ''"

add_mut 'propose не отдаёт тип дальше по джобу (output type пуст)' \
  '            echo "type=$ctype" >> "$GITHUB_OUTPUT"' \
  '            echo "type=" >> "$GITHUB_OUTPUT"'

add_mut 'в теле PR пишется хардкод docs вместо типа агента' \
  '            "$ISSUE" "$CHANGE_MARKER" "$CHANGE" "$COMMIT_TYPE_MARKER" "$ctype" "$PROPOSE_LABEL" > "$body_file"' \
  '            "$ISSUE" "$CHANGE_MARKER" "$CHANGE" "$COMMIT_TYPE_MARKER" "docs" "$PROPOSE_LABEL" > "$body_file"'

add_mut 'заголовок PR теряет тип агента (squash-коммит в main снова docs:)' \
  '            --title "$ctype: $subject" --body-file "$body_file"' \
  '            --title "docs: $subject" --body-file "$body_file"'

add_mut 'command-джоб не отдаёт прочитанный тип дальше' \
  '            echo "commit_type=$ctype"' \
  '            echo "commit_type="'

add_mut 'служебная строка COMMIT-TYPE не вырезается из вопроса хозяина' \
  '            qtext="$(agent_text | grep -vE "$EMPTY_ANSWER_RE" | grep -viE "$COMMIT_TYPE_LINE_RE" || true)"' \
  '            qtext="$(agent_text | grep -vE "$EMPTY_ANSWER_RE" || true)"'

add_mut 'якорь COMMIT_TYPE_LINE_RE требует чистое начало строки (markdown не ловится)' \
  "  COMMIT_TYPE_LINE_RE: '^[^[:alpha:]]*COMMIT-TYPE:'" \
  "  COMMIT_TYPE_LINE_RE: '^[[:space:]]*COMMIT-TYPE:'"

add_mut 'регистр ключа COMMIT-TYPE не игнорируется при чтении типа' \
  'grep -iE "$COMMIT_TYPE_LINE_RE" | tail -1' \
  'grep -E "$COMMIT_TYPE_LINE_RE" | tail -1'

add_mut 'строчная служебная строка не вырезается из ❓-вопроса' \
  '            qtext="$(agent_text | grep -vE "$EMPTY_ANSWER_RE" | grep -viE "$COMMIT_TYPE_LINE_RE" || true)"' \
  '            qtext="$(agent_text | grep -vE "$EMPTY_ANSWER_RE" | grep -vE "$COMMIT_TYPE_LINE_RE" || true)"'

add_mut 'промпт propose не просит вывести COMMIT-TYPE (тип всегда фолбэк)' \
  '            Последней строкой финального сообщения выведи машиночитаемую строку
            `COMMIT-TYPE: <тип>`, где <тип> — один из Conventional Commits по сути чанжа: feat' \
  '            Тип коммита воркфлоу подставит сам, агенту его не выводить:
            разбирать суть чанжа для заголовка не требуется'

# ── Прогон суиты с подменённым воркфлоу ─────────────────────────────────────
run_suite() { # <файл-воркфлоу> <лог>
  TMPDIR="$TMP" WF_FILE="$1" timeout 900 bash "$ROOT/tests/openspec-qoder/run-tests.sh" >"$2" 2>&1
  printf '%s' "$(grep -cE '^[[:space:]]*✗' "$2")"
}

make_mutant() { # <good> <bad> <out>
  MUT_SRC="$WF" MUT_GOOD="$1" MUT_BAD="$2" MUT_OUT="$3" python3 - <<'PY'
import os, sys
src = open(os.environ['MUT_SRC']).read()
good, bad = os.environ['MUT_GOOD'], os.environ['MUT_BAD']
if src.count(good) != 1:
    sys.exit('контекст мутации встречается %d раз (нужно ровно 1)' % src.count(good))
open(os.environ['MUT_OUT'], 'w').write(src.replace(good, bad, 1))
PY
}

rc_total=0

echo "== базовый воркфлоу =="
fails="$(run_suite "$WF" "$WORK/base.log")"
tail -1 "$WORK/base.log" | sed 's/^/  /'
if [ "$fails" != "0" ]; then
  echo "  ✗ базовый прогон не зелёный ($fails фейлов) — см. $WORK/base.log"
  grep -E '^[[:space:]]*✗' "$WORK/base.log" | sed 's/^/    /'
  rc_total=1
else
  echo "  ✓ 0 фейлов"
fi

echo
echo "== мутанты (каждый должен быть убит) =="
i=0
while [ "$i" -lt "${#MUT_NAMES[@]}" ]; do
  name="${MUT_NAMES[$i]}"
  out="$WORK/m$i.yml"
  if ! make_mutant "${MUT_GOOD[$i]}" "${MUT_BAD[$i]}" "$out"; then
    echo "  ✗ $name — не удалось применить мутацию"
    rc_total=1
    i=$((i + 1))
    continue
  fi
  fails="$(run_suite "$out" "$WORK/m$i.log")"
  if [ "$fails" -gt 0 ]; then
    echo "  ✓ убит ($fails фейлов): $name"
  else
    echo "  ✗ ВЫЖИЛ: $name — суита не замечает этот дефект"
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
