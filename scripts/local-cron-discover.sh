#!/bin/sh
# Локальный «cron» для discovery: дергает /api/cron/discover раз в сутки через launchd.
# Использование: ./scripts/local-cron-discover.sh [порт]
# Установка расписания: см. scripts/com.mentoria.discover.plist

PORT="${1:-3000}"
SECRET="${CRON_SECRET:-local-dev-cron-secret}"
LOG="${DISCOVERY_CRON_LOG:-/tmp/mentoria-discover.log}"

{
  echo "=== $(date -u +%Y-%m-%dT%H:%M:%SZ) run on port ${PORT} ==="
  curl -sS -m 280 -X POST "http://127.0.0.1:${PORT}/api/cron/discover" \
    -H "Authorization: Bearer ${SECRET}" \
    -H 'Content-Type: application/json'
  echo
} >> "$LOG" 2>&1

tail -20 "$LOG"
