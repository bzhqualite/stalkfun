// Script à exécuter dans la console du navigateur sur stalk.fun/print-scan
// Ce script surveille les nouveaux tokens et les envoie au bot local

(function() {
  const BOT_URL = 'http://localhost:3000';
  const POLL_INTERVAL = 5000; // 5 secondes

  let knownTokens = new Set();
  let isRunning = false;

  // Extraire les adresses de tokens depuis la page
  function extractTokenAddresses() {
    const addresses = [];

    // Méthode 1: Liens vers les pages de trading
    document.querySelectorAll('a[href*="/trading/"]').forEach(link => {
      const match = link.href.match(/\/trading\/([A-Za-z0-9]{32,44})/);
      if (match && match[1]) {
        addresses.push(match[1]);
      }
    });

    return [...new Set(addresses)];
  }

  // Envoyer les nouveaux tokens au bot
  async function sendTokensToBot(newAddresses) {
    try {
      const response = await fetch(`${BOT_URL}/api/add-tokens`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ tokenAddresses: newAddresses }),
      });

      if (response.ok) {
        const data = await response.json();
        console.log('✅ Tokens envoyés au bot:', data);
        return data;
      } else {
        console.error('❌ Erreur envoi au bot:', response.status);
      }
    } catch (error) {
      console.error('❌ Bot non accessible:', error.message);
    }
    return null;
  }

  // Scanner la page pour les nouveaux tokens
  async function scanPage() {
    const addresses = extractTokenAddresses();
    const newAddresses = addresses.filter(addr => !knownTokens.has(addr));

    if (newAddresses.length > 0) {
      console.log(`🔍 ${newAddresses.length} nouveau(x) token(s) détecté(s)`);

      // Envoyer au bot
      await sendTokensToBot(newAddresses);

      // Marquer comme connus
      newAddresses.forEach(addr => knownTokens.add(addr));
    }
  }

  // Démarrer la surveillance
  function start() {
    if (isRunning) {
      console.log('⚠️ Déjà en cours');
      return;
    }

    isRunning = true;
    console.log('🚀 StalkFun Capturer démarré');
    console.log(`   URL du bot: ${BOT_URL}`);
    console.log(`   Intervalle: ${POLL_INTERVAL / 1000}s`);

    // Scan initial
    const initialAddresses = extractTokenAddresses();
    initialAddresses.forEach(addr => knownTokens.add(addr));
    console.log(`📋 ${initialAddresses.length} token(s) existant(s) ignoré(s)`);

    // Scans périodiques
    setInterval(scanPage, POLL_INTERVAL);

    // Observer les changements DOM pour détecter les nouveaux tokens immédiatement
    const observer = new MutationObserver(() => {
      scanPage();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  // Arrêter
  function stop() {
    isRunning = false;
    console.log('🛑 Capturer arrêté');
  }

  // Exposer les fonctions globalement
  window.stalkfunCapturer = {
    start,
    stop,
    scan: scanPage,
    getKnownTokens: () => [...knownTokens],
    sendToken: async (address) => {
      const result = await sendTokensToBot([address]);
      knownTokens.add(address);
      return result;
    }
  };

  console.log(`
╔════════════════════════════════════════════════╗
║   StalkFun Token Capturer                      ║
║                                                ║
║   Commandes:                                   ║
║   - stalkfunCapturer.start()  : Démarrer       ║
║   - stalkfunCapturer.stop()   : Arrêter        ║
║   - stalkfunCapturer.scan()   : Scanner        ║
║   - stalkfunCapturer.sendToken('addr')         ║
╚════════════════════════════════════════════════╝
  `);
})();
