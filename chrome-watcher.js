// Chrome Watcher - Surveille l'onglet print-scan via Chrome DevTools Protocol
// Ce script doit tourner en parallèle du bot principal

import fs from 'fs';
import http from 'http';

const SCAN_INTERVAL = 3000; // 3 secondes
const NEW_TOKENS_FILE = './new-tokens.txt';
const KNOWN_TOKENS_FILE = './data/trades.json';

let knownTokens = new Set();

// Charger les tokens déjà connus
function loadKnownTokens() {
  try {
    // Depuis les trades
    if (fs.existsSync(KNOWN_TOKENS_FILE)) {
      const data = JSON.parse(fs.readFileSync(KNOWN_TOKENS_FILE, 'utf8'));
      if (data.trades) {
        data.trades.forEach(t => knownTokens.add(t.tokenAddress));
      }
    }
    // Depuis new-tokens.txt
    if (fs.existsSync(NEW_TOKENS_FILE)) {
      const lines = fs.readFileSync(NEW_TOKENS_FILE, 'utf8').split('\n');
      lines.forEach(line => {
        const addr = line.trim();
        if (addr && addr.endsWith('pump')) {
          knownTokens.add(addr);
        }
      });
    }
    console.log(`📂 ${knownTokens.size} tokens déjà connus`);
  } catch (e) {
    console.error('Erreur chargement tokens:', e.message);
  }
}

// Récupérer les onglets Chrome via DevTools Protocol
async function getChromeTab() {
  return new Promise((resolve, reject) => {
    const req = http.get('http://localhost:9222/json', (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const tabs = JSON.parse(data);
          const printScanTab = tabs.find(t => t.url && t.url.includes('stalk.fun/print-scan'));
          resolve(printScanTab);
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(5000, () => {
      req.destroy();
      reject(new Error('Timeout'));
    });
  });
}

// Scanner l'onglet pour les tokens
async function scanTab(tab) {
  // Utiliser WebSocket pour exécuter du JS dans l'onglet
  const WebSocket = (await import('ws')).default;

  return new Promise((resolve, reject) => {
    const ws = new WebSocket(tab.webSocketDebuggerUrl);

    ws.on('open', () => {
      // Exécuter JS pour extraire les adresses pump
      ws.send(JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: {
          expression: `
            (function() {
              const html = document.documentElement.innerHTML;
              const matches = html.match(/[1-9A-HJ-NP-Za-km-z]{30,44}pump/g) || [];
              return [...new Set(matches)];
            })()
          `,
          returnByValue: true
        }
      }));
    });

    ws.on('message', (data) => {
      try {
        const response = JSON.parse(data.toString());
        if (response.id === 1 && response.result && response.result.result) {
          const tokens = response.result.result.value || [];
          ws.close();
          resolve(tokens);
        }
      } catch (e) {
        // Ignorer
      }
    });

    ws.on('error', reject);

    setTimeout(() => {
      ws.close();
      reject(new Error('WebSocket timeout'));
    }, 10000);
  });
}

// Boucle principale
async function main() {
  console.log('');
  console.log('╔════════════════════════════════════════════════════════════╗');
  console.log('║  🔍 Chrome Watcher - Surveillance print-scan               ║');
  console.log('╠════════════════════════════════════════════════════════════╣');
  console.log('║  1. Lance Chrome avec: chrome --remote-debugging-port=9222 ║');
  console.log('║  2. Ouvre https://stalk.fun/print-scan et connecte-toi     ║');
  console.log('║  3. Ce script détectera les nouveaux tokens automatiquement║');
  console.log('╚════════════════════════════════════════════════════════════╝');
  console.log('');

  loadKnownTokens();

  let scanCount = 0;

  while (true) {
    scanCount++;

    try {
      const tab = await getChromeTab();

      if (!tab) {
        if (scanCount % 6 === 1) {
          console.log('⚠️ Aucun onglet print-scan trouvé. Ouvre https://stalk.fun/print-scan dans Chrome.');
        }
      } else {
        const tokens = await scanTab(tab);
        const newTokens = tokens.filter(t => !knownTokens.has(t));

        if (newTokens.length > 0) {
          console.log(`\n🎯 ${newTokens.length} nouveau(x) token(s) détecté(s)!`);

          for (const token of newTokens) {
            knownTokens.add(token);
            fs.appendFileSync(NEW_TOKENS_FILE, token + '\n');
            console.log(`   ✅ ${token.slice(0, 8)}...${token.slice(-6)}`);
          }
        } else if (scanCount % 6 === 1) {
          console.log(`🔍 Scan #${scanCount}: ${tokens.length} tokens sur la page, aucun nouveau`);
        }
      }
    } catch (e) {
      if (scanCount % 6 === 1) {
        console.log(`⚠️ Chrome non accessible (lance avec --remote-debugging-port=9222)`);
      }
    }

    await new Promise(r => setTimeout(r, SCAN_INTERVAL));
  }
}

main().catch(console.error);
