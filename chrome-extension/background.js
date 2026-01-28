// Service worker pour l'extension
// Gère le scan en arrière-plan même quand l'onglet n'est pas au focus

const BOT_URL = 'http://localhost:3000';
const SCAN_INTERVAL_SECONDS = 3;

let knownTokens = new Set();
let isRunning = false;
let stats = { sent: 0, errors: 0 };

// Créer une alarme pour scanner régulièrement
chrome.alarms.create('scanTokens', { periodInMinutes: SCAN_INTERVAL_SECONDS / 60 });

// Écouter l'alarme
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'scanTokens' && isRunning) {
    await scanPrintScanTab();
  }
});

// Scanner l'onglet print-scan
async function scanPrintScanTab() {
  try {
    // Trouver l'onglet stalk.fun/print-scan
    const tabs = await chrome.tabs.query({ url: '*://stalk.fun/print-scan*' });

    if (tabs.length === 0) {
      console.log('❌ Aucun onglet print-scan trouvé');
      return;
    }

    const tab = tabs[0];

    // Exécuter un script pour extraire les tokens
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const addresses = [];
        document.querySelectorAll('a[href*="/trading/"]').forEach(link => {
          const match = link.href.match(/\/trading\/([A-Za-z0-9]{32,50})/);
          if (match && match[1]) {
            addresses.push(match[1]);
          }
        });
        return [...new Set(addresses)];
      }
    });

    if (results && results[0] && results[0].result) {
      const addresses = results[0].result;
      await processNewTokens(addresses, tab.id);
    }
  } catch (error) {
    console.error('Erreur scan:', error);
  }
}

// Traiter les nouveaux tokens
async function processNewTokens(addresses, tabId) {
  const newAddresses = addresses.filter(addr => !knownTokens.has(addr));

  if (newAddresses.length > 0) {
    console.log(`🔍 ${newAddresses.length} nouveau(x) token(s) détecté(s)`);

    for (const address of newAddresses) {
      knownTokens.add(address);
      await sendTokenToBot(address, tabId);
      await new Promise(r => setTimeout(r, 500));
    }
  }
}

// Envoyer un token au bot
async function sendTokenToBot(tokenAddress, tabId) {
  try {
    const response = await fetch(`${BOT_URL}/api/add-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tokenAddress }),
    });

    if (response.ok) {
      const data = await response.json();
      if (data.success) {
        stats.sent++;
        const symbol = data.trade?.tokenSymbol || 'UNKNOWN';
        console.log(`✅ Token envoyé: ${symbol}`);

        // Notification Chrome
        chrome.notifications.create({
          type: 'basic',
          iconUrl: 'icon128.png',
          title: '💰 ACHAT SIMULÉ!',
          message: `${symbol} - 0.1 SOL investi`,
          priority: 2
        });

        // Mettre à jour le badge
        chrome.action.setBadgeText({ text: stats.sent.toString() });
        chrome.action.setBadgeBackgroundColor({ color: '#00ff88' });

        // Injecter une alerte visuelle dans l'onglet
        try {
          await chrome.scripting.executeScript({
            target: { tabId },
            func: (sym, name) => {
              // Créer l'alerte visuelle
              let container = document.getElementById('stalkfun-alerts');
              if (!container) {
                container = document.createElement('div');
                container.id = 'stalkfun-alerts';
                container.style.cssText = 'position:fixed;top:20px;right:20px;z-index:999999;display:flex;flex-direction:column;gap:10px;pointer-events:none;';
                document.body.appendChild(container);
              }

              const alert = document.createElement('div');
              alert.style.cssText = 'background:linear-gradient(135deg,#00d4ff 0%,#7b2cbf 100%);color:white;padding:16px 24px;border-radius:12px;font-family:-apple-system,BlinkMacSystemFont,sans-serif;font-size:14px;font-weight:500;box-shadow:0 10px 40px rgba(0,0,0,0.4);animation:slideIn 0.3s ease;max-width:350px;';
              alert.innerHTML = `<div style="display:flex;align-items:center;gap:12px;"><div style="font-size:28px;">💰</div><div><div style="font-size:16px;font-weight:bold;">ACHAT SIMULÉ!</div><div style="opacity:0.9;">${sym}</div><div style="font-size:12px;opacity:0.7;">${name}</div><div style="font-size:11px;margin-top:4px;opacity:0.8;">0.1 SOL investi</div></div></div>`;

              if (!document.getElementById('stalkfun-styles')) {
                const style = document.createElement('style');
                style.id = 'stalkfun-styles';
                style.textContent = '@keyframes slideIn{from{transform:translateX(100%);opacity:0;}to{transform:translateX(0);opacity:1;}}';
                document.head.appendChild(style);
              }

              container.appendChild(alert);
              setTimeout(() => alert.remove(), 5000);

              // Son
              try {
                const ctx = new AudioContext();
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.frequency.setValueAtTime(523.25, ctx.currentTime);
                osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.1);
                osc.frequency.setValueAtTime(783.99, ctx.currentTime + 0.2);
                osc.type = 'sine';
                gain.gain.setValueAtTime(0.3, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
                osc.start(ctx.currentTime);
                osc.stop(ctx.currentTime + 0.3);
              } catch(e) {}
            },
            args: [data.trade?.tokenSymbol || 'UNKNOWN', data.trade?.tokenName || '']
          });
        } catch (e) {
          // Ignorer erreurs d'injection
        }

        return true;
      }
    } else {
      stats.errors++;
    }
  } catch (error) {
    stats.errors++;
    console.error(`❌ Bot non accessible: ${error.message}`);
  }
  return false;
}

// Démarrer la surveillance
async function start() {
  if (isRunning) return;

  isRunning = true;
  console.log('▶️ Surveillance démarrée (background)');

  // Charger les tokens existants
  const tabs = await chrome.tabs.query({ url: '*://stalk.fun/print-scan*' });
  if (tabs.length > 0) {
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId: tabs[0].id },
        func: () => {
          const addresses = [];
          document.querySelectorAll('a[href*="/trading/"]').forEach(link => {
            const match = link.href.match(/\/trading\/([A-Za-z0-9]{32,50})/);
            if (match && match[1]) addresses.push(match[1]);
          });
          return [...new Set(addresses)];
        }
      });

      if (results && results[0] && results[0].result) {
        results[0].result.forEach(addr => knownTokens.add(addr));
        console.log(`📋 ${knownTokens.size} token(s) existant(s) ignoré(s)`);
      }
    } catch (e) {
      console.error('Erreur chargement initial:', e);
    }
  }

  chrome.action.setBadgeBackgroundColor({ color: '#00ff88' });
  chrome.action.setBadgeText({ text: 'ON' });

  // Déclencher un scan immédiat
  await scanPrintScanTab();
}

// Arrêter la surveillance
function stop() {
  isRunning = false;
  console.log('⏹️ Surveillance arrêtée');
  chrome.action.setBadgeText({ text: 'OFF' });
  chrome.action.setBadgeBackgroundColor({ color: '#ff4466' });
}

// Reset
function reset() {
  knownTokens.clear();
  stats = { sent: 0, errors: 0 };
  chrome.action.setBadgeText({ text: isRunning ? 'ON' : '' });
  console.log('🔄 Tokens réinitialisés');
}

// Écouter les messages
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.action) {
    case 'START':
      start();
      sendResponse({ success: true });
      break;
    case 'STOP':
      stop();
      sendResponse({ success: true });
      break;
    case 'RESET':
      reset();
      sendResponse({ success: true });
      break;
    case 'GET_STATUS':
      sendResponse({
        isRunning,
        stats: {
          known: knownTokens.size,
          sent: stats.sent,
          errors: stats.errors
        }
      });
      break;
    case 'SCAN_NOW':
      scanPrintScanTab();
      sendResponse({ success: true });
      break;
  }
  return true;
});

// Auto-démarrer quand l'extension est chargée
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({ tokenCount: 0 });
  start();
});

// Démarrer aussi quand le service worker se réveille
start();
