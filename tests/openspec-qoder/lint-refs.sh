#!/usr/bin/env bash
# Статический линтер .github/workflows/*.yml: проверяет, что все ссылки на
# outputs/inputs разрешаются в объявленные шаги, джобы и входы.
#
# usage: lint-refs.sh <workflow.yml>
#
# Ловит класс багов, невидимый shell-тестами: опечатку в `steps.<id>.outputs.<key>`,
# ссылку на шаг, объявленный НИЖЕ (раннер подставит пустую строку), output-ключ,
# который шаг ни разу не дописывает в $GITHUB_OUTPUT, `needs.<job>.outputs.<k>`
# без объявления в jobs.<job>.outputs, input, которого нет в on.workflow_dispatch.
# Каждая проблема — строка `<№ строки>: <текст>`; выход 1, если есть хоть одна.
#
# awk только mawk-совместимый: файл читается в массив, структурный проход и
# проход по ссылкам выполняются в END (нельзя проверять ссылки до того, как
# собраны id и output-ключи — они объявляются ниже по файлу).
set -uo pipefail

WF="${1:?usage: lint-refs.sh <workflow.yml>}"
[ -f "$WF" ] || { echo "lint-refs: нет файла $WF" >&2; exit 2; }

# апостроф передаём переменной: он ломает awk-программу в одинарных кавычках
# (bash-printf '%c' 39 даёт «3», поэтому символ берём из самого awk)
AWK_SQ="$(awk 'BEGIN { printf "%c", 39 }')"

awk -v sq="$AWK_SQ" '
function ltrim(s) { sub(/^[ \t]+/, "", s); return s }
function rtrim(s) { sub(/[ \t\r]+$/, "", s); return s }
function trim(s)  { return rtrim(ltrim(s)) }
function ind(s)   { match(s, /^[ \t]*/); return RLENGTH }
function key(line) { return trim(substr(line, 1, index(line, ":") - 1)) }
function val(line,  v) { v = substr(line, index(line, ":") + 1); return trim(v) }
function iscomment(s) { return ltrim(s) ~ /^#/ }
function bad(no, msg) { printf "%d: %s\n", no, msg; found = 1 }

{ n = NR; L[NR] = $0 }

END {
  job = ""; stepno = 0; curid = ""; in_steps = 0; in_out = 0; in_wdi = 0
  # ── проход 1: структура ────────────────────────────────────────────────────
  for (i = 1; i <= n; i++) {
    line = L[i]; t = ltrim(line); d = ind(line)
    if (t == "" || iscomment(line)) { note(i); continue }

    if (d == 0 && t ~ /^jobs:/) { in_jobs = 1; continue }
    if (!in_jobs) {
      if (d == 4 && t ~ /^inputs:/ && in_wd) { in_wdi = 1; continue }
      if (d == 2 && t ~ /^workflow_dispatch:/) { in_wd = 1; continue }
      if (in_wdi && d == 6) { inputs[key(t)] = 1; continue }
      if (d <= 4 && t !~ /^inputs:/) in_wdi = 0
      if (d == 0) in_wd = 0
      note(i); continue
    }

    if (d == 2 && t ~ /^[A-Za-z0-9_-]+:$/) { job = key(t); jobseen[job] = 1; stepno = 0; curid = ""; in_steps = 0; in_out = 0; note(i); continue }
    if (d == 4 && t ~ /^outputs:/) { in_out = 1; note(i); continue }
    if (d == 4 && t ~ /^steps:/) { in_out = 0; in_steps = 1; note(i); continue }
    if (in_out && d == 6) { jobout[job, key(t)] = 1; note(i); continue }
    if (d == 6 && t ~ /^- /) {
      stepno++; curid = ""; usesflag = 0
      rest = trim(substr(t, 3))
      if (rest ~ /^[A-Za-z0-9_-]+:/) attr(rest, i)
      note(i); continue
    }
    if (in_steps && d == 8 && t ~ /^[A-Za-z0-9_-]+:/) { attr(t, i); note(i); continue }
    if (in_steps && curid != "" && d >= 10 && t ~ /^echo /) {
      if (match(t, "echo [" sq "\"][A-Za-z_][A-Za-z0-9_]*[=<]")) {
        k = substr(t, RSTART + 6, RLENGTH - 7)
        emits[job, curid] = emits[job, curid] " " k " "
      }
    }
    note(i)
  }

  # ── проход 2: ссылки ───────────────────────────────────────────────────────
  for (i = 1; i <= n; i++) {
    if (iscomment(L[i])) continue
    refs(L[i], i, LJ[i], LN[i], LI[i])
  }
  exit found ? 1 : 0
}

# запоминаем: к какому джобу/шагу относится строка
function note(i) { LJ[i] = job; LN[i] = stepno; LI[i] = in_steps }

function attr(t, i,   a, v) {
  a = key(t); v = val(t)
  if (a == "id")  { idof = v; if ((job, v) in stepidx) bad(i, "джоб " job ": id: " v " объявлен дважды"); stepidx[job, v] = stepno; kind[job, v] = usesflag ? "action" : "run"; curid = v }
  else if (a == "uses" && v != "") { usesflag = 1; if (curid != "") kind[job, curid] = "action" }
}

function refs(s, i, j, no, instep,   tok, a, id, k, j2) {
  while (match(s, /steps\.[A-Za-z0-9_.-]+\.outputs\.[A-Za-z0-9_-]+/)) {
    tok = substr(s, RSTART, RLENGTH); s = substr(s, RSTART + RLENGTH)
    split(substr(tok, 7), a, ".outputs."); id = a[1]; k = a[2]
    if (j == "") { bad(i, "ссылка steps." id ".outputs." k " вне джоба"); continue }
    if (!((j, id) in stepidx)) { bad(i, "джоб " j ": шаг с id: " id " не объявлен, а steps." id ".outputs." k " на него ссылается"); continue }
    if (instep && stepidx[j, id] >= no) { bad(i, "джоб " j ": steps." id ".outputs." k " ссылается на шаг #" stepidx[j, id] ", который идёт не раньше текущего #" no " → раннер даст пустую строку"); continue }
    if (kind[j, id] != "action" && index(emits[j, id], " " k " ") == 0) bad(i, "джоб " j ": шаг " id " никогда не пишет output " k " в $GITHUB_OUTPUT")
  }
  while (match(s, /needs\.[A-Za-z0-9_.-]+\.outputs\.[A-Za-z0-9_-]+/)) {
    tok = substr(s, RSTART, RLENGTH); s = substr(s, RSTART + RLENGTH)
    split(substr(tok, 7), a, ".outputs."); j2 = a[1]; k = a[2]
    if (!(j2 in jobseen)) { bad(i, "needs." j2 ": джоб " j2 " не объявлен"); continue }
    if (!((j2, k) in jobout)) bad(i, "needs." j2 ".outputs." k ": джоб " j2 " не объявил его в jobs." j2 ".outputs")
  }
  while (match(s, /(github\.event\.)?inputs\.[A-Za-z0-9_-]+/)) {
    tok = substr(s, RSTART, RLENGTH); s = substr(s, RSTART + RLENGTH)
    sub(/^.*inputs\./, "", tok)
    if (!(tok in inputs)) bad(i, "input " tok " не объявлен в on.workflow_dispatch.inputs")
  }
}
' "$WF"
