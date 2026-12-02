#!/usr/bin/env bash
# Линтер вызовов gh в извлечённых run-блоках: каждый длинный флаг сверяется с
# реальной справкой `gh <подкоманда> --help`; выдуманная подкоманда тоже ловится
# (справка по ней не существует).
#
# usage: lint-gh-flags.sh <steps-dir> [--cache <dir>]
#
# <steps-dir> — каталог с *.sh (обычно то, что выдал extract-steps.sh).
# В stdout — по строке на проблему; exit 1, если есть хоть одна; exit 3, если gh
# не найден (тогда проверка невозможна, и тест обязан сказать об этом вслух).
#
# Токенайзер awk: кавычки (jq-программы с `|` и `--` внутри строки не считаются),
# комментарии (проза «gh pr view не принимает --head» не проверяется), переносы
# строк через обратный слеш, разделители команд `; | & ( ) < >`.
set -uo pipefail

STEPS="${1:?usage: lint-gh-flags.sh <steps-dir> [--cache <dir>]}"
[ -d "$STEPS" ] || { echo "lint-gh-flags: нет каталога $STEPS" >&2; exit 2; }
CACHE="${2:-}"
[ "$CACHE" = --cache ] && CACHE="${3:-}"
CACHE="${CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/oq-gh-flags}"
GH_BIN="${GH_BIN:-$(command -v gh || true)}"
[ -n "$GH_BIN" ] || { echo "lint-gh-flags: gh не найден — проверка флагов невозможна" >&2; exit 3; }
mkdir -p "$CACHE" || exit 2

# апостроф для awk-программы (литералом в одинарных кавычках его не записать)
SQ="$(awk 'BEGIN { printf "%c", 39 }')"
hits=0

while IFS= read -r -d '' f; do
  # разбор файла на вызовы gh: печатается "подкоманда|флаг флаг ..." на каждый
  plans="$(SQ="$SQ" awk '
    function flush() { if (tok != "") { T[++nt] = tok; tok = "" } }
    {
      line = $0
      if (line ~ /\\$/) { buf = buf substr(line, 1, length(line) - 1) " "; next }
      buf = buf line "\n"
    }
    END {
      sq = ENVIRON["SQ"]
      s = buf; i = 1; n = length(s); qt = ""; tok = ""; nt = 0
      while (i <= n) {
        c = substr(s, i, 1)
        if (qt != "") {                          # внутри кавычек ищем только закрытие
          if (qt == "\"" && c == "\\") { tok = tok substr(s, i + 1, 1); i += 2; continue }
          if (c == qt) { qt = ""; i++; continue }
          tok = tok c; i++; continue
        }
        if (c == sq || c == "\"") { qt = c; i++; continue }
        if (c == "\\") { tok = tok substr(s, i + 1, 1); i += 2; continue }
        if (c == "#" && tok == "" && (i == 1 || substr(s, i - 1, 1) ~ /[ \t\n]/)) {
          flush()
          while (i <= n && substr(s, i, 1) != "\n") i++
          continue
        }
        if (c ~ /[ \t]/) { flush(); i++; continue }
        if (c == "\n") { flush(); T[++nt] = "\n"; i++; continue }
        if (c ~ /[;|&()<>]/) { flush(); T[++nt] = c; i++; continue }
        tok = tok c; i++
      }
      flush()

      for (k = 1; k <= nt; k++) {
        if (T[k] != "gh") continue
        a = ""; b = ""; j = k + 1
        while (j <= nt && T[j] ~ /^[a-z][a-z-]*$/) {
          if (a == "") a = T[j]
          else if (b == "" && a != "api") b = T[j]
          else break
          j++
        }
        if (a == "") continue
        flags = ""
        while (j <= nt) {
          t = T[j]
          if (t == "\n" || t == ";" || t == "|" || t == "&" || t == "(" || t == ")" || t == "<" || t == ">") break
          if (t == "gh") break
          if (t ~ /^--/) { sub(/=.*/, "", t); flags = flags " " t }
          j++
        }
        printf "%s %s|%s\n", a, b, flags
      }
    }' "$f")" || { echo "lint-gh-flags: awk упал на $f" >&2; hits=$((hits + 1)); continue; }

  [ -n "$plans" ] || continue
  while IFS='|' read -r cmd flags; do
    # «api » / «pr view» → «api» / «pr view»
    cmd="$(printf '%s' "$cmd" | tr -s ' ' | sed 's/^ //; s/ $//')"
    [ -n "$cmd" ] || continue
    allow="$CACHE/$(printf '%s' "$cmd" | tr ' /' '__').txt"
    # `gh pr views --help` молча печатает справку родителя и возвращает 0,
    # поэтому существование подкоманды проверяем по списку команд родителя
    case "$cmd" in
      *) sub="${cmd#* }"; top="${cmd%% *}"
         if [ "$sub" != "$cmd" ]; then
           subs="$CACHE/subs_$top.txt"
           if [ ! -s "$subs" ]; then
             "$GH_BIN" "$top" --help 2>/dev/null | grep -oE '^  [a-z][a-z0-9-]*:' | tr -d ' :' | sort -u > "$subs" || true
           fi
           if [ -s "$subs" ] && ! grep -qxF -- "$sub" "$subs"; then
             printf '%s: нет подкоманды «gh %s» (у gh %s есть только: %s)\n' \
               "$(basename "$f")" "$cmd" "$top" "$(tr '\n' ' ' < "$subs")"
             hits=$((hits + 1)); continue
           fi
         fi ;;
    esac
    if [ ! -s "$allow" ]; then
      # shellcheck disable=SC2086
      if ! "$GH_BIN" $cmd --help > "$allow.tmp" 2>/dev/null; then
        printf '%s: нет такой подкоманды: gh %s\n' "$(basename "$f")" "$cmd"
        hits=$((hits + 1)); rm -f "$allow.tmp"; continue
      fi
      grep -oE -- '--[a-z][a-z0-9-]*' "$allow.tmp" | sort -u > "$allow"
      rm -f "$allow.tmp"
    fi
    for fl in $flags; do
      grep -qxF -- "$fl" "$allow" \
        || { printf '%s: у «gh %s» нет флага %s\n' "$(basename "$f")" "$cmd" "$fl"; hits=$((hits + 1)); }
    done
  done <<< "$plans"
done < <(find "$STEPS" -name '*.sh' -print0 | sort -z)

[ "$hits" -eq 0 ] || exit 1
exit 0
