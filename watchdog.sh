#!/bin/bash
# Watchdog pour StalkFun Bot
# Vérifie toutes les 30 secondes si le serveur répond et le relance si nécessaire

cd "$(dirname "$0")"

LOG_FILE="./watchdog.log"
PID_FILE="./bot.pid"

log() {
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

start_bot() {
  log "🚀 Démarrage du bot..."
  node src/index.js >> ./bot.log 2>&1 &
  echo $! > "$PID_FILE"
  log "✅ Bot démarré avec PID $(cat $PID_FILE)"
}

check_bot() {
  # Vérifier si le serveur répond
  if curl -s --max-time 5 http://localhost:3000/api/status > /dev/null 2>&1; then
    return 0  # Bot OK
  else
    return 1  # Bot down
  fi
}

stop_bot() {
  if [ -f "$PID_FILE" ]; then
    PID=$(cat "$PID_FILE")
    if kill -0 "$PID" 2>/dev/null; then
      log "🛑 Arrêt du bot (PID: $PID)..."
      kill "$PID" 2>/dev/null
      sleep 2
      kill -9 "$PID" 2>/dev/null
    fi
    rm -f "$PID_FILE"
  fi
  # Tuer tous les processus node du bot
  pkill -f "node src/index.js" 2>/dev/null
}

# Gérer CTRL+C
trap 'log "⛔ Watchdog arrêté"; stop_bot; exit 0' SIGINT SIGTERM

log "🐕 Watchdog démarré"
log "   Intervalle de vérification: 30 secondes"
log "   Dashboard: http://localhost:3000"

# Premier démarrage
stop_bot
sleep 1
start_bot
sleep 3

# Boucle de surveillance
FAIL_COUNT=0
while true; do
  sleep 30

  if check_bot; then
    if [ $FAIL_COUNT -gt 0 ]; then
      log "✅ Bot de nouveau opérationnel"
    fi
    FAIL_COUNT=0
  else
    FAIL_COUNT=$((FAIL_COUNT + 1))
    log "⚠️ Bot ne répond pas (tentative $FAIL_COUNT/3)"

    if [ $FAIL_COUNT -ge 3 ]; then
      log "❌ Bot down - Redémarrage..."
      stop_bot
      sleep 2
      start_bot
      sleep 5
      FAIL_COUNT=0
    fi
  fi
done
