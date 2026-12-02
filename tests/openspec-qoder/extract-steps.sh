#!/usr/bin/env bash
# Извлекает исполняемый bash из .github/workflows/*..yml в отдельные файлы, чтобы
# тесты гоняли ровно те же скрипты, что видит раннер, а не их копию в тесте.
#
# usage: extract-steps.sh <workflow.yml> <out-dir>
#
# На выходе в <out-dir>:
#   MANIFEST                 job/step-атрибуты + базовый путь каждого шага
#                            (колонки: base, job, №, name, id, uses, if, working-directory)
#   GLOBAL.env               workflow-level env (пары KEY<TAB>VALUE)
#   <job>.job.env            job-level env
#   <NN>__<slug>.sh          тело run:
#   <NN>__<slug>.env         env шага (KEY<TAB>VALUE, значения уже с ${EXPR_NNN})
#   <NN>__<slug>.with        with:-блок (для рендера prompt)
#   <NN>__<slug>.if          if:-условие
#   exprs.txt                таблица «NNN<TAB>исходное ${{ }}-выражение»
#
# Каждое ${{ ... }} заменяется на ${EXPR_NNN}: GitHub подставляет их в текст шага
# до запуска shell, поэтому тест просто экспортирует EXPR_* со значениями из контекста.
set -euo pipefail

WF="${1:?usage: extract-steps.sh <workflow.yml> <out-dir>}"
OUT="${2:?usage: extract-steps.sh <workflow.yml> <out-dir>}"
[ -f "$WF" ] || { echo "extract-steps: нет файла $WF" >&2; exit 2; }

mkdir -p "$OUT"
: > "$OUT/MANIFEST"
: > "$OUT/exprs.txt"
: > "$OUT/GLOBAL.env"

WF="$WF" OUT="$OUT" awk '
function ltrim(s) { sub(/^[ \t]+/, "", s); return s }
function rtrim(s) { sub(/[ \t\r]+$/, "", s); return s }
function ind(s,   a) { a = match(s, /^ */); return RLENGTH }
function slug(s,   t) { t = tolower(s); gsub(/[^a-z0-9]+/, "-", t); gsub(/^-+|-+$/, "", t); return substr(t, 1, 40) }
function closeblk() { cur = ""; mode = backmode; backmode = "" }
# YAML-кавычки значения не входят в значение: на раннере в env попадает уже чистая строка.
# Символы кавычек получены через %c — литеральный апостроф внутри awk-программы,
# обрамлённой одинарными кавычками shell, разрушил бы её.
function unq(s,   a, q) {
  a = sprintf("%c", 39); q = sprintf("%c", 34)
  if (length(s) >= 2 && ((substr(s, 1, 1) == a && substr(s, length(s), 1) == a) || (substr(s, 1, 1) == q && substr(s, length(s), 1) == q)))
    return substr(s, 2, length(s) - 2)
  return s
}

# ${{ ... }} -> ${EXPR_NNN}, оригинал складываем в таблицу выражений
function rexpr(s,   out, i, j, e) {
  out = ""
  while ((i = index(s, "${{")) > 0) {
    out = out substr(s, 1, i - 1)
    s = substr(s, i + 3)
    j = index(s, "}}")
    if (j == 0) { out = out "${{"; continue }
    e = rtrim(ltrim(substr(s, 1, j - 1)))
    s = substr(s, j + 2)
    if (!(e in IDX)) { NP++; IDX[e] = sprintf("%03d", NP); BYORD[NP] = e }
    out = out "${EXPR_" IDX[e] "}"
  }
  return out s
}

function newstep(line,   a, k, v) {
  nstep++
  sname = ""; sid = ""; suses = ""; sif = ""; swd = ""
  a = ltrim(substr(line, index(line, "-") + 1))
  k = index(a, ":")
  if (k > 0) {
    v = rtrim(ltrim(substr(a, k + 1)))
    k = rtrim(ltrim(substr(a, 1, k - 1)))
    if (k == "name") sname = v
    else if (k == "uses") suses = v
    else if (k == "id") sid = v
  }
  base = OUTDIR "/" job "/" sprintf("%02d", nstep) "__" slug((sname != "" ? sname : (suses != "" ? suses : sid)))
}

function flushstep(   f, wd) {
  if (nstep == 0) return
  # шаг выполняется в working-directory шага, иначе в defaults.run.working-directory джоба
  wd = (swd != "" ? swd : jwd)
  f = base ".meta"
  print "job=" job > f
  print "index=" nstep > f
  print "name=" sname > f
  print "id=" sid > f
  print "uses=" suses > f
  print "run=" (hasrun ? base ".sh" : "") > f
  print "if=" sif > f
  print "working-directory=" wd > f
  close(f)
  print base "\t" job "\t" nstep "\t" sname "\t" sid "\t" suses "\t" sif "\t" wd > MANIFEST
}

function kv(line, sep, file,   k, v) {
  if (line ~ /^[ \t]*#/) return
  if (index(line, ":") == 0) return
  k = rtrim(substr(line, 1, index(line, ":") - 1))
  gsub(/^[ \t]+/, "", k)
  v = rtrim(ltrim(substr(line, index(line, ":") + 1)))
  if (v == "" || v == "|-" || v == "|" || v == ">" || v == ">-") return
  v = unq(v)
  print k "\t" rexpr(v) > file
}

BEGIN {
  MANIFEST = ENVIRON["OUT"] "/MANIFEST"
  EXPRSF = ENVIRON["OUT"] "/exprs.txt"
  OUTDIR = ENVIRON["OUT"]
  mode = "pre"; job = ""; nstep = 0; NP = 0; jwd = ""
}

{ line = $0 }

# внутри собираемых блоков комментарии и пустые строки — часть тела
mode == "run" || mode == "with" {
  if (line ~ /^[ \t]*$/ || ind(line) >= bodyind) { print rexpr(rtrim(substr(line, bodyind + 1))) > cur; next }
  closeblk()
}
mode == "stepenv" || mode == "jobenv" || mode == "globalenv" {
  if (line ~ /^[ \t]*$/) next
  if (ind(line) != bodyind) { closeblk() } else { kv(line, ":", cur); next }
}

# ── верхний уровень ───────────────────────────────────────────────────────────
ind(line) == 0 && line !~ /^[ \t]*#/ && line !~ /^[ \t]*$/ {
  if (line ~ /^jobs:[ \t]*$/) { mode = "jobs"; next }
  if (line ~ /^env:[ \t]*$/) {
    mode = "globalenv"; bodyind = 2; cur = OUTDIR "/GLOBAL.env"; backmode = "pre"; next
  }
  mode = "skip"; next
}
mode == "skip" && line ~ /^[ \t]*$/ { next }
mode == "skip" && ind(line) > 0 { next }

# ── jobs.<job>.defaults.run.working-directory ─────────────────────────────────
# Правила стоят ВЫШЕ разбора jobs/job/steps: выход из вложенного блока по dedent
# должен обработать ту же строку повторно (awk правила идут по порядку файла).
# closeblk() для этого не годится: он пишет mode=backmode и обнуляет его.
mode == "jobdefwd" {
  if (line ~ /^[ \t]*$/ || line ~ /^[ \t]*#/) next
  if (ind(line) == 8 && line ~ /^        working-directory:[ \t]*/) {
    jwd = unq(rtrim(ltrim(substr(line, index(line, ":") + 1))))
    next
  }
  if (ind(line) <= 6) { mode = "jobdef" } else next
}
mode == "jobdef" {
  if (line ~ /^[ \t]*$/ || line ~ /^[ \t]*#/) next
  if (ind(line) == 6 && line ~ /^      run:[ \t]*$/) { mode = "jobdefwd"; next }
  if (ind(line) <= 4) { mode = "job" } else next
}

# ── список jobs ───────────────────────────────────────────────────────────────
mode == "jobs" || mode == "job" || mode == "steps" || mode == "jobenv" {
  if (line ~ /^[ \t]*$/ || line ~ /^[ \t]*#/) next

  if (ind(line) == 2 && line ~ /^  [A-Za-z0-9_.-]+:[ \t]*$/) {
    if (mode == "steps") { flushstep() }
    job = rtrim(substr(ltrim(line), 1, length(ltrim(line)) - 1))
    system("mkdir -p \"" OUTDIR "/" job "\"")
    nstep = 0
    jwd = ""
    mode = "job"
    next
  }
}

mode == "job" {
  if (ind(line) == 4) {
    if (line ~ /^    steps:[ \t]*$/) { mode = "steps"; next }
    if (line ~ /^    env:[ \t]*$/) {
      mode = "jobenv"; bodyind = 6; cur = OUTDIR "/" job ".job.env"; backmode = "job"; next
    }
    if (line ~ /^    defaults:[ \t]*$/) { mode = "jobdef"; next }
    next
  }
  if (ind(line) < 4) { mode = "jobs"; }
}

mode == "steps" {
  if (ind(line) == 6 && line ~ /^      - /) { flushstep(); newstep(line); hasrun = 0; next }
  if (ind(line) == 8) {
    if (line ~ /^        (id|name|uses):/) {
      v = rtrim(ltrim(substr(line, index(line, ":") + 1)))
      if (line ~ /^        id:/) sid = v
      else if (line ~ /^        name:/) sname = v
      else suses = v
      next
    }
    if (line ~ /^        if:/) { sif = rexpr(rtrim(ltrim(substr(line, index(line, ":") + 1)))); next }
    if (line ~ /^        working-directory:[ \t]*/) {
      swd = unq(rtrim(ltrim(substr(line, index(line, ":") + 1))))
      next
    }
    if (line ~ /^        env:[ \t]*$/) {
      mode = "stepenv"; bodyind = 10; cur = base ".env"; backmode = "steps"; next
    }
    if (line ~ /^        with:[ \t]*$/) {
      mode = "with"; bodyind = 10; cur = base ".with"; backmode = "steps"; next
    }
    if (line ~ /^        run:[ \t]*([|>-]+)?$/) {
      mode = "run"; bodyind = 10; cur = base ".sh"; hasrun = 1; backmode = "steps"; next
    }
    if (line ~ /^        run:[ \t]+/) {
      # inline-форма: run: команда (без блок-скаляра) — тоже полноценный шаг
      hasrun = 1
      print rexpr(unq(rtrim(ltrim(substr(line, index(line, ":") + 1))))) > base ".sh"
      next
    }
    next
  }
  if (ind(line) < 8 && ind(line) >= 2) { mode = "job"; }
}

END {
  flushstep()
  for (i = 1; i <= NP; i++) print sprintf("%03d", i) "\t" BYORD[i] > EXPRSF
  close(EXPRSF)
}
' "$WF"

nsteps=$(wc -l < "$OUT/MANIFEST" | tr -d ' ')
nrun=$(find "$OUT" -name '*.sh' | wc -l | tr -d ' ')
echo "extract-steps: шагов=$nsteps (с run: $nrun), выражений=$(wc -l < "$OUT/exprs.txt" | tr -d ' ')"
