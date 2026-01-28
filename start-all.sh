#!/bin/bash
# Lance le bot complet avec surveillance Chrome

cd "$(dirname "$0")"

echo "╔════════════════════════════════════════════════════════════╗"
echo "║  🚀 Démarrage du bot StalkFun                              ║"
echo "╚════════════════════════════════════════════════════════════╝"
echo ""

# Tuer les anciens processus
pkill -f "node src/index.js" 2>/dev/null
pkill -f "node chrome-watcher.js" 2>/dev/null
lsof -i :3000 2>/dev/null | grep LISTEN | awk '{print $2}' | xargs kill -9 2>/dev/null

sleep 1

# Lancer le bot principal
echo "📊 Lancement du bot principal..."
node src/index.js > bot.log 2>&1 &
BOT_PID=$!

sleep 2

# Lancer le watcher Chrome
echo "🔍 Lancement du watcher Chrome..."
node chrome-watcher.js > watcher.log 2>&1 &
WATCHER_PID=$!

echo ""
echo "✅ Bot lancé (PID: $BOT_PID)"
echo "✅ Watcher lancé (PID: $WATCHER_PID)"
echo ""
echo "📋 Instructions:"
echo "   1. Lance Chrome avec: /Applications/Google\\ Chrome.app/Contents/MacOS/Google\\ Chrome --remote-debugging-port=9222"
echo "   2. Ouvre https://stalk.fun/print-scan et connecte-toi"
echo "   3. Le watcher détectera automatiquement les nouveaux tokens"
echo ""
echo "📊 Dashboard: http://localhost:3000"
echo "📝 Logs bot: tail -f bot.log"
echo "📝 Logs watcher: tail -f watcher.log"
echo ""
echo "Pour arrêter: pkill -f 'node src/index.js' && pkill -f 'node chrome-watcher.js'"
