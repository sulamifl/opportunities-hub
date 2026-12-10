#!/bin/sh
# Локальный «cron» для discovery: раз в сутки дергает /api/cron/discover.
# Сам поднимает dev-сервер, если тот не отвечает: launchd не гарантирует,
# что рядом уже крутится `next dev`, а задание без сервера просто молчит.
# Использование: ./scripts/local-cron-discover.sh [порт]
# Установка расписания: см. scripts/com.mentoria.discover.plist

set -u

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${1:-3000}"
LOG="${DISCOVERY_CRON_LOG:-/tmp/mentoria-discover.log}"

# launchd запускает задание с минимальным PATH: node живёт в nvm, npm — в homebrew.
NODE_BIN="${MENTORIA_NODE_BIN:-$(ls -d "$HOME"/.nvm/versions/node/v*/bin 2>/dev/null | tail -1)}"
PATH="${NODE_BIN:-/usr/local/bin}:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
export PATH

# Секрет крона берём из .env.local: launchd не читает окружение терминала.
SECRET="${CRON_SECRET:-}"
if [ -z "$SECRET" ] && [ -f "$PROJECT_DIR/.env.local" ]; then
  SECRET="$(grep '^CRON_SECRET=' "$PROJECT_DIR/.env.local" | cut -d= -f2- | tr -d '\r')"
fi
SECRET="${SECRET:-local-dev-cron-secret}"

log() {
  echo "$@" >> "$LOG"
}

alive() {
  [ "$(curl -s -o /dev/null -w '%{http_code}' -m 5 "http://127.0.0.1:${PORT}/api/discover")" != "000" ]
}

log "=== $(date -u +%Y-%m-%dT%H:%M:%SZ) run on port ${PORT} ==="

if ! alive; then
  log "сервер на ${PORT} не отвечает — поднимаю next dev"
  cd "$PROJECT_DIR" || exit 1
  nohup npm run dev -- --port "$PORT" >> /tmp/mentoria-next-dev.log 2>&1 &
  waited=0
  while [ "$waited" -lt 120 ]; do
    sleep 5
    waited=$((waited + 5))
    if alive; then
      log "сервер поднялся через ${waited}с"
      break
    fi
  done
  if ! alive; then
    log "сервер не поднялся за 120с — прогон пропущен, смотри /tmp/mentoria-next-dev.log"
    exit 1
  fi
fi

curl -sS -m 280 -X POST "http://127.0.0.1:${PORT}/api/cron/discover" \
  -H "Authorization: Bearer ${SECRET}" \
  -H 'Content-Type: application/json' >> "$LOG" 2>&1
echo >> "$LOG"

# За прогон в лог улетают килобайты JSON: подрезаем, чтобы файл не рос вечно.
if [ -f "$LOG" ] && [ "$(wc -l < "$LOG")" -gt 2000 ]; then
  tail -2000 "$LOG" > "${LOG}.tmp" && mv "${LOG}.tmp" "$LOG"
fi

tail -20 "$LOG"
