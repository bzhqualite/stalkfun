// Content script pour stalk.fun/print-scan
// Surveille la page et capture les nouveaux tokens

(function() {
  const BOT_URL = 'http://localhost:3000';
  const SCAN_INTERVAL = 3000; // 3 secondes

  let knownTokens = new Set();
  let isRunning = false;
  let stats = { sent: 0, errors: 0 };

  console.log('🚀 StalkFun Bot Extension chargée');

  // Créer le conteneur d'alertes visuelles
  function createAlertContainer() {
    if (document.getElementById('stalkfun-alerts')) return;

    const container = document.createElement('div');
    container.id = 'stalkfun-alerts';
    container.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      z-index: 999999;
      display: flex;
      flex-direction: column;
      gap: 10px;
      pointer-events: none;
    `;
    document.body.appendChild(container);
  }

  // Afficher une alerte visuelle
  function showAlert(tokenSymbol, tokenName, success = true) {
    createAlertContainer();
    const container = document.getElementById('stalkfun-alerts');

    const alert = document.createElement('div');
    alert.style.cssText = `
      background: ${success ? 'linear-gradient(135deg, #00d4ff 0%, #7b2cbf 100%)' : 'linear-gradient(135deg, #ff4466 0%, #ff0000 100%)'};
      color: white;
      padding: 16px 24px;
      border-radius: 12px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 14px;
      font-weight: 500;
      box-shadow: 0 10px 40px rgba(0,0,0,0.4);
      animation: slideIn 0.3s ease, fadeOut 0.5s ease 4.5s forwards;
      pointer-events: auto;
      max-width: 350px;
    `;

    alert.innerHTML = `
      <div style="display: flex; align-items: center; gap: 12px;">
        <div style="font-size: 28px;">${success ? '💰' : '❌'}</div>
        <div>
          <div style="font-size: 16px; font-weight: bold;">${success ? 'ACHAT SIMULÉ!' : 'ERREUR'}</div>
          <div style="opacity: 0.9;">${tokenSymbol}</div>
          <div style="font-size: 12px; opacity: 0.7;">${tokenName || ''}</div>
          <div style="font-size: 11px; margin-top: 4px; opacity: 0.8;">0.1 SOL investi</div>
        </div>
      </div>
    `;

    // Ajouter le style d'animation si pas déjà présent
    if (!document.getElementById('stalkfun-styles')) {
      const style = document.createElement('style');
      style.id = 'stalkfun-styles';
      style.textContent = `
        @keyframes slideIn {
          from { transform: translateX(100%); opacity: 0; }
          to { transform: translateX(0); opacity: 1; }
        }
        @keyframes fadeOut {
          from { opacity: 1; }
          to { opacity: 0; }
        }
      `;
      document.head.appendChild(style);
    }

    container.appendChild(alert);

    // Jouer un son
    playSound(success);

    // Supprimer après 5 secondes
    setTimeout(() => {
      alert.remove();
    }, 5000);
  }

  // Jouer un son de notification
  function playSound(success = true) {
    try {
      const audioContext = new (window.AudioContext || window.webkitAudioContext)();
      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();

      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);

      if (success) {
        // Son de succès (deux notes montantes)
        oscillator.frequency.setValueAtTime(523.25, audioContext.currentTime); // C5
        oscillator.frequency.setValueAtTime(659.25, audioContext.currentTime + 0.1); // E5
        oscillator.frequency.setValueAtTime(783.99, audioContext.currentTime + 0.2); // G5
      } else {
        // Son d'erreur (note descendante)
        oscillator.frequency.setValueAtTime(400, audioContext.currentTime);
        oscillator.frequency.setValueAtTime(300, audioContext.currentTime + 0.15);
      }

      oscillator.type = 'sine';
      gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.3);

      oscillator.start(audioContext.currentTime);
      oscillator.stop(audioContext.currentTime + 0.3);
    } catch (e) {
      // Ignorer les erreurs audio
    }
  }

  // Extraire les adresses de tokens depuis la page
  function extractTokenAddresses() {
    const addresses = [];

    // Chercher les liens vers les pages de trading
    document.querySelectorAll('a[href*="/trading/"]').forEach(link => {
      const match = link.href.match(/\/trading\/([A-Za-z0-9]{32,50})/);
      if (match && match[1]) {
        addresses.push(match[1]);
      }
    });

    return [...new Set(addresses)];
  }

  // Envoyer un token au bot
  async function sendTokenToBot(tokenAddress) {
    try {
      const response = await fetch(`${BOT_URL}/api/add-token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ tokenAddress }),
      });

      if (response.ok) {
        const data = await response.json();
        if (data.success) {
          stats.sent++;
          const symbol = data.trade?.tokenSymbol || 'UNKNOWN';
          const name = data.trade?.tokenName || '';
          console.log(`✅ Token envoyé: ${symbol}`);

          // Alerte visuelle
          showAlert(symbol, name, true);

          // Notifier le popup (avec gestion d'erreur)
          try {
            chrome.runtime.sendMessage({
              type: 'TOKEN_SENT',
              token: data.trade
            });
          } catch (e) {
            // Extension rechargée, ignorer
          }

          return true;
        } else {
          console.log(`⏭️ Token ignoré: ${data.message}`);
        }
      } else {
        stats.errors++;
        console.error(`❌ Erreur HTTP: ${response.status}`);
        showAlert('Erreur', `HTTP ${response.status}`, false);
      }
    } catch (error) {
      stats.errors++;
      console.error(`❌ Bot non accessible: ${error.message}`);
      showAlert('Bot non accessible', 'Vérifiez que le serveur tourne', false);
    }
    return false;
  }

  // Scanner la page pour les nouveaux tokens
  async function scanPage() {
    const addresses = extractTokenAddresses();
    const newAddresses = addresses.filter(addr => !knownTokens.has(addr));

    if (newAddresses.length > 0) {
      console.log(`🔍 ${newAddresses.length} nouveau(x) token(s) détecté(s)`);

      for (const address of newAddresses) {
        knownTokens.add(address);
        await sendTokenToBot(address);
        // Petit délai entre les envois
        await new Promise(r => setTimeout(r, 500));
      }
    }

    // Envoyer les stats au popup (avec gestion d'erreur)
    try {
      chrome.runtime.sendMessage({
        type: 'STATS_UPDATE',
        stats: {
          known: knownTokens.size,
          sent: stats.sent,
          errors: stats.errors,
          isRunning
        }
      });
    } catch (e) {
      // Extension rechargée, ignorer
    }
  }

  // Démarrer la surveillance
  function start() {
    if (isRunning) return;

    isRunning = true;
    console.log('▶️ Surveillance démarrée');

    // Scan initial - marquer les tokens existants comme connus
    const initialAddresses = extractTokenAddresses();
    initialAddresses.forEach(addr => knownTokens.add(addr));
    console.log(`📋 ${initialAddresses.length} token(s) existant(s) ignoré(s)`);

    // Scans périodiques
    window.scanInterval = setInterval(scanPage, SCAN_INTERVAL);

    // Observer les changements DOM
    window.domObserver = new MutationObserver((mutations) => {
      // Vérifier si de nouveaux liens ont été ajoutés
      let hasNewLinks = false;
      for (const mutation of mutations) {
        if (mutation.addedNodes.length > 0) {
          for (const node of mutation.addedNodes) {
            if (node.nodeType === 1 && (node.matches?.('a[href*="/trading/"]') || node.querySelector?.('a[href*="/trading/"]'))) {
              hasNewLinks = true;
              break;
            }
          }
        }
        if (hasNewLinks) break;
      }

      if (hasNewLinks) {
        scanPage();
      }
    });

    window.domObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });

    try {
      chrome.runtime.sendMessage({ type: 'STATUS_CHANGE', isRunning: true });
    } catch (e) {
      // Extension rechargée, ignorer
    }
  }

  // Arrêter la surveillance
  function stop() {
    isRunning = false;

    if (window.scanInterval) {
      clearInterval(window.scanInterval);
      window.scanInterval = null;
    }

    if (window.domObserver) {
      window.domObserver.disconnect();
      window.domObserver = null;
    }

    console.log('⏹️ Surveillance arrêtée');
    try {
      chrome.runtime.sendMessage({ type: 'STATUS_CHANGE', isRunning: false });
    } catch (e) {
      // Extension rechargée, ignorer
    }
  }

  // Réinitialiser les tokens connus
  function reset() {
    knownTokens.clear();
    stats = { sent: 0, errors: 0 };
    console.log('🔄 Tokens réinitialisés');
  }

  // Écouter les messages du popup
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
        scanPage();
        sendResponse({ success: true });
        break;
    }
    return true;
  });

  // Démarrer automatiquement
  start();
})();
