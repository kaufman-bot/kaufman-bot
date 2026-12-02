#!/usr/bin/env bash
# Ожидание healthcheck-статуса docker-контейнера для start-dev.sh / start-prod.sh.
#
# Прежний вариант в каждом скрипте:
#   while [ "$(docker inspect --format='{{json .State.Health}}' NAME 2>/dev/null | grep -o '"Status":"healthy"')" != '"Status":"healthy"' ]; do sleep 2; done
# Он крутился вечно, если контейнер не существует, упал или поднялся без healthcheck:
# `docker inspect` писал ошибку в /dev/null, grep давал пустую строку, а `sleep 2`
# превращал старт в бесконечное ожидание без единого сообщения об ошибке.
#
# Пороги вынесены в окружение, чтобы тесты (tests/ops-scripts) не ждали две минуты:
#   HEALTH_WAIT_TRIES     число проверок (default 60)
#   HEALTH_WAIT_INTERVAL  пауза между проверками в секундах (default 2)

wait_healthy() { # <имя контейнера>
  local c="$1" i status
  local tries="${HEALTH_WAIT_TRIES:-60}" interval="${HEALTH_WAIT_INTERVAL:-2}"
  for ((i = 0; i < tries; i++)); do
    status="$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' "$c" 2>/dev/null || echo missing)"
    case "$status" in
      healthy)
        echo "$c is healthy"
        return 0
        ;;
      # контейнер без healthcheck считать готовым: иначе ждём заведомо неизвестное
      no-healthcheck)
        echo "$c запущен без healthcheck — считаем готовым"
        return 0
        ;;
      missing | exited | dead | restarting)
        echo "✗ контейнер $c недоступен ($status); см. docker compose logs $c" >&2
        return 1
        ;;
    esac
    sleep "$interval"
  done
  echo "✗ $c не стал healthy за $((tries * interval))s (последний статус: $status)" >&2
  return 1
}
