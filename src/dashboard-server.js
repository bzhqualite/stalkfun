import express from 'express';
import { WebSocketServer } from 'ws';
import { createServer } from 'http';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { CONFIG } from './config.js';
import { storage } from './storage.js';
import { scanner } from './scanner.js';
import { priceTracker } from './price-tracker.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

// CORS pour permettre les requêtes depuis stalk.fun
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Servir les fichiers statiques
app.use(express.static(join(__dirname, '../public')));
app.use(express.json());

// API Routes
app.get('/api/trades', (req, res) => {
  res.json(storage.getAllTrades());
});

app.get('/api/trades/active', (req, res) => {
  res.json(storage.getActiveTrades());
});

app.get('/api/stats', (req, res) => {
  res.json(storage.getStats());
});

app.get('/api/status', (req, res) => {
  res.json({
    scanner: scanner.getStatus(),
    priceTracker: priceTracker.getStatus(),
    config: {
      buyAmountSOL: CONFIG.BUY_AMOUNT_SOL,
      scanInterval: CONFIG.SCAN_INTERVAL,
      priceUpdateInterval: CONFIG.PRICE_UPDATE_INTERVAL,
      tpslEnabled: CONFIG.TP_SL_ENABLED,
      tpLevels: CONFIG.TP_LEVELS,
      stopLossPercent: CONFIG.STOP_LOSS_PERCENT,
      minBagPercent: CONFIG.MIN_BAG_PERCENT,
      trailingStop: CONFIG.TRAILING_STOP,
    },
  });
});

// Obtenir les trades vendus
app.get('/api/trades/sold', (req, res) => {
  res.json(storage.getSoldTrades());
});

app.post('/api/clear', (req, res) => {
  storage.clearAllTrades();
  broadcastToClients({ type: 'clear' });
  res.json({ success: true });
});

// Ajouter un token manuellement
app.post('/api/add-token', async (req, res) => {
  const { tokenAddress } = req.body;
  if (!tokenAddress) {
    return res.status(400).json({ success: false, message: 'tokenAddress requis' });
  }
  const result = await scanner.addToken(tokenAddress);
  res.json(result);
});

// Ajouter plusieurs tokens
app.post('/api/add-tokens', async (req, res) => {
  const { tokenAddresses } = req.body;
  if (!tokenAddresses || !Array.isArray(tokenAddresses)) {
    return res.status(400).json({ success: false, message: 'tokenAddresses requis (array)' });
  }
  const results = [];
  for (const address of tokenAddresses) {
    const result = await scanner.addToken(address);
    results.push({ address, ...result });
    await new Promise(r => setTimeout(r, 300)); // Délai pour éviter rate limiting
  }
  res.json({ results });
});

// Recevoir les logs du scraper
app.post('/api/log', (req, res) => {
  const { level, message } = req.body;
  broadcastToClients({
    type: 'log',
    level: level || 'info',
    message: message || ''
  });
  res.json({ success: true });
});

// Recevoir le statut du scraper
app.post('/api/scraper-status', (req, res) => {
  const status = req.body;
  broadcastToClients({
    type: 'scraperStatus',
    status
  });
  res.json({ success: true });
});

// WebSocket pour les mises à jour en temps réel
const clients = new Set();

wss.on('connection', (ws) => {
  clients.add(ws);
  console.log('📱 Nouveau client dashboard connecté');

  // Envoyer l'état initial
  ws.send(JSON.stringify({
    type: 'init',
    trades: storage.getAllTrades(),
    stats: storage.getStats(),
    status: {
      scanner: scanner.getStatus(),
      priceTracker: priceTracker.getStatus(),
    },
  }));

  ws.on('close', () => {
    clients.delete(ws);
    console.log('📴 Client dashboard déconnecté');
  });
});

function broadcastToClients(message) {
  const data = JSON.stringify(message);
  for (const client of clients) {
    if (client.readyState === 1) { // WebSocket.OPEN
      client.send(data);
    }
  }
}

// Envoyer un log au dashboard
function sendLog(level, message) {
  broadcastToClients({
    type: 'log',
    level,
    message,
  });
}

// Envoyer le statut du scraper
function sendScraperStatus() {
  broadcastToClients({
    type: 'scraperStatus',
    status: scanner.getStatus(),
  });
}

// Connecter les événements du scanner et tracker
scanner.onNewToken = (trade) => {
  broadcastToClients({
    type: 'newTrade',
    trade,
    stats: storage.getStats(),
  });
  sendLog('trade', `💰 ACHAT: ${trade.tokenSymbol} @ MCap ${(trade.initialMcap / 1000).toFixed(1)}K`);
};

scanner.onScanComplete = (stats) => {
  sendScraperStatus();
  if (stats.newTokens > 0) {
    sendLog('success', `🔍 Scan #${stats.scanCount}: ${stats.newTokens} nouveau(x) token(s) trouvé(s)`);
  }
};

scanner.onError = (error) => {
  sendLog('error', `❌ Erreur scanner: ${error.message}`);
};

priceTracker.onPriceUpdate = (trade) => {
  broadcastToClients({
    type: 'priceUpdate',
    trade,
    stats: storage.getStats(),
  });
};

// Log périodique du tracker (toutes les 5 mises à jour)
let priceUpdateCount = 0;
const originalOnPriceUpdate = priceTracker.onPriceUpdate;
priceTracker.onPriceUpdate = (trade) => {
  originalOnPriceUpdate(trade);
  priceUpdateCount++;
  if (priceUpdateCount % 5 === 0) {
    const stats = storage.getStats();
    const pnlSign = stats.totalPnlUSD >= 0 ? '+' : '';
    sendLog('info', `📈 Update #${priceUpdateCount}: PnL ${pnlSign}$${stats.totalPnlUSD.toFixed(2)} (${pnlSign}${stats.totalPnlPercent.toFixed(1)}%)`);
  }
};

priceTracker.onTradeSold = (trade) => {
  broadcastToClients({
    type: 'tradeSold',
    trade,
    stats: storage.getStats(),
  });
};

priceTracker.onPartialSell = (result) => {
  // Gérer aussi l'activation du trailing stop
  if (result.type === 'trailingActivated') {
    broadcastToClients({
      type: 'trailingActivated',
      trade: result.trade,
      stats: storage.getStats(),
    });
    return;
  }

  broadcastToClients({
    type: 'partialSell',
    trade: result.trade,
    sellInfo: result.sellInfo,
    level: result.level,
    stats: storage.getStats(),
  });
};

// Démarrer le serveur
export function startDashboardServer() {
  return new Promise((resolve) => {
    server.listen(CONFIG.DASHBOARD_PORT, () => {
      console.log(`\n🌐 Dashboard disponible sur: http://localhost:${CONFIG.DASHBOARD_PORT}`);
      resolve();
    });
  });
}

// Si exécuté directement
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startDashboardServer().then(() => {
    scanner.start();
    priceTracker.start();
  });
}

export { broadcastToClients };
