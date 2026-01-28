#!/bin/bash
# Script pour redémarrer le serveur StalkFun

cd "$(dirname "$0")"

# Arrêter le serveur existant
pkill -f "node src/index.js" 2>/dev/null

# Attendre que le port soit libéré
sleep 1

# Démarrer le nouveau serveur
node src/index.js &

echo "✅ Serveur redémarré sur http://localhost:3000"
