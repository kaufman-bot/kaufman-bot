#!/usr/bin/env bash
# Публичный адрес dev-туннеля в консоли `npm run start:dev` (сажает start-dev.sh).
#
# backend поднимает tuna сам (backend/src/services/dev-tunnel.service.ts) и пишет
# адрес в собственный лог; под PM2 этот лог уходит в ~/.pm2/logs, поэтому в том
# терминале, где запустили start:dev, адреса не видно. Здесь тот же адрес
# читается из CLI tuna: `tuna tunnel list --json` — формат для скриптов объявлен
# в самой справке tuna, поэтому вывод не связан с форматом логов Nest.
#
# Две вещи, без которых показ адреса был бы враньём:
#   • берётся только активный туннель, форвардящий на DEV_TUNNEL_PORT;
#   • адреса, жившие на порту до старта, исключаются снимком DEV_TUNNEL_BEFORE:
#     хост tuna ротируется на каждый процесс и умирает вместе с ним, так что
#     адрес прошлого запуска — это гарантированно несуществующий сайт.
#
# Пороги вынесены в окружение, чтобы тесты (tests/ops-scripts) не ждали минуту:
#   DEV_TUNNEL_WAIT_TRIES     число проверок (default 60)
#   DEV_TUNNEL_WAIT_INTERVAL  пауза между проверками в секундах (default 1)

# Значение ключа из backend/.env (кавычки снимаются, закомментированная строка
# считается отсутствующей — в dev протухший TELEGRAM_WEBHOOK_BASE_URL именно так
# и отключают).
dev_tunnel_env_value() { # <ключ> [файл]
  local key="$1" file="${2:-backend/.env}" value
  [ -f "$file" ] || return 0
  value="$(sed -nE "s/^[[:space:]]*(export[[:space:]]+)?${key}=//p" "$file" | tail -1)" || value=''
  value="${value%$'\r'}"
  if [ "${value#\"}" != "$value" ]; then
    value="${value#\"}"
    value="${value%\"}"
  fi
  if [ "${value#\'}" != "$value" ]; then
    value="${value#\'}"
    value="${value%\'}"
  fi
  printf '%s' "$value"
}

# Порт, на который туннель должен форвардить: окружение, иначе backend/.env,
# иначе 4200 (как в DevTunnelService).
dev_tunnel_port() {
  local port="${DEV_TUNNEL_PORT:-}"
  [ -n "$port" ] || port="$(dev_tunnel_env_value DEV_TUNNEL_PORT)"
  case "$port" in '' | *[!0-9]*) port=4200 ;; esac
  printf '%s' "$port"
}

# Не пустой TELEGRAM_WEBHOOK_BASE_URL перебивает dev-туннель: tuna не запускается,
# и ждать адреса в списке туннелей бессмысленно.
dev_tunnel_explicit_base() {
  local base="${TELEGRAM_WEBHOOK_BASE_URL:-}"
  [ -n "$base" ] || base="$(dev_tunnel_env_value TELEGRAM_WEBHOOK_BASE_URL)"
  printf '%s' "$base"
}

# Активные публичные URL туннелей на нашем порту (tuna перечисляет новые первыми).
dev_tunnel_live_urls() {
  local target="127.0.0.1:$(dev_tunnel_port)"
  tuna tunnel list --json 2>/dev/null |
    jq -r --arg target "$target" \
      '[.[]? | select(.active == true and .forwards_to == $target) | .public_url] | .[]' \
      2>/dev/null
}

# Снимок туннелей до `pm2 start`: вызывается из start-dev.sh, результат
# передаётся в show_dev_tunnel_access через DEV_TUNNEL_BEFORE.
dev_tunnel_snapshot() {
  if ! command -v tuna > /dev/null 2>&1; then return 0; fi
  if ! command -v jq > /dev/null 2>&1; then return 0; fi
  if [ -n "$(dev_tunnel_explicit_base)" ]; then return 0; fi
  dev_tunnel_live_urls || true
}

# Блок «как попасть наружу» для консоли запуска. Всегда возвращает 0: отсутствие
# туннеля не считается ошибкой старта dev-окружения.
show_dev_tunnel_access() {
  local base url candidate known i
  local tries="${DEV_TUNNEL_WAIT_TRIES:-60}" interval="${DEV_TUNNEL_WAIT_INTERVAL:-1}"

  base="$(dev_tunnel_explicit_base)"
  if [ -n "$base" ]; then
    printf '   Tunnel:    %s\n' "$base"
    printf '              задан TELEGRAM_WEBHOOK_BASE_URL — tuna backend не поднимает,\n'
    printf '              адрес протухает вместе с прошлым процессом tuna\n'
    return 0
  fi

  if ! command -v tuna > /dev/null 2>&1 || ! command -v jq > /dev/null 2>&1; then
    printf '   Tunnel:    адрес печатает backend — npx pm2 logs kaufman-bot-backend (в PATH нет tuna или jq)\n'
    return 0
  fi

  known="
${DEV_TUNNEL_BEFORE-}
"
  printf '▶ Жду адрес dev-туннеля (tuna → 127.0.0.1:%s)...' "$(dev_tunnel_port)"
  url=''
  for ((i = 0; i < tries; i++)); do
    while IFS= read -r candidate; do
      [ -n "$candidate" ] || continue
      case "$known" in
        *"
$candidate
"*) continue ;;
      esac
      url="$candidate"
      break
    done < <(dev_tunnel_live_urls || true)
    if [ -n "$url" ]; then break; fi
    sleep "$interval"
  done

  if [ -n "$url" ]; then
    printf '\n   Tunnel:    %s\n' "$url"
    printf '              tuna → http://127.0.0.1:%s, Telegram webhook: %s/api/telegram/webhook/<botId>\n' \
      "$(dev_tunnel_port)" "$url"
  else
    printf '\n   Tunnel:    адреса нет за %s проверок — npx pm2 logs kaufman-bot-backend\n' "$tries"
  fi
}
