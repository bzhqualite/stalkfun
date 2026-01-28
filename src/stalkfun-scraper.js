import { chromium } from 'playwright';
import fs from 'fs';
import { CONFIG } from './config.js';

class StalkFunScraper {
  constructor() {
    this.browser = null;
    this.page = null;
    this.isRunning = false;
    this.knownTokens = new Set();
    this.onNewToken = null;
    this.scanCount = 0;
    this.lastScanTime = null;
  }

  async start() {
    if (this.isRunning) {
      console.log('⚠️ Scraper déjà en cours');
      return;
    }

    // Mode Chrome MCP - surveille un onglet Chrome ouvert
    console.log('🌐 Scraper Chrome MCP activé');
    console.log('   ℹ️ Garde un onglet Chrome ouvert sur https://stalk.fun/print-scan');
    console.log('   ℹ️ Le bot synchronisera automatiquement les nouveaux tokens');
    this.isRunning = true;

    // Charger les tokens existants
    await this.loadExistingTokens();
    return;

    console.log('🌐 Démarrage du scraper avec profil dédié...');

    try {
      // Utiliser un profil dédié pour le bot (dans le dossier du projet)
      const userDataDir = './chrome-profile';

      // Créer le dossier s'il n'existe pas
      if (!fs.existsSync(userDataDir)) {
        fs.mkdirSync(userDataDir, { recursive: true });
        console.log('   📁 Profil Chrome créé: ' + userDataDir);
        console.log('   ⚠️ PREMIÈRE FOIS: Vous devez vous connecter à stalk.fun!');
        console.log('   ⚠️ Lancez: node src/stalkfun-scraper.js --login');
      }

      // Lancer avec le contexte persistant en utilisant Chrome installé
      const isLoginMode = process.argv.includes('--login');
      const context = await chromium.launchPersistentContext(userDataDir, {
        headless: !isLoginMode,
        channel: 'chrome', // Utilise Chrome installé au lieu de Chromium
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-blink-features=AutomationControlled'
        ]
      });

      if (isLoginMode) {
        console.log('');
        console.log('╔════════════════════════════════════════════════════════════╗');
        console.log('║  🔐 MODE CONNEXION - Fenêtre Chrome ouverte                ║');
        console.log('║                                                            ║');
        console.log('║  1. Connecte-toi à stalk.fun avec Google                   ║');
        console.log('║  2. Assure-toi de voir les tokens sur /print-scan          ║');
        console.log('║  3. Une fois connecté, appuie sur Ctrl+C                   ║');
        console.log('║                                                            ║');
        console.log('╚════════════════════════════════════════════════════════════╝');
        console.log('');
      }

      this.browser = context;
      this.page = context.pages()[0] || await context.newPage();

      // Intercepter les réponses réseau pour capturer les tokens
      this.capturedTokens = new Set();

      // IMPORTANT: Ne capturer QUE les tokens de l'API print-scan-leaderboard
      // Cette API est spécifique à la page /print-scan
      this.page.on('response', async (response) => {
        try {
          const url = response.url();
          // Ne s'intéresser QU'à l'API print-scan-leaderboard (spécifique à /print-scan)
          if (url.includes('print-scan-leaderboard')) {
            const contentType = response.headers()['content-type'] || '';
            if (contentType.includes('json')) {
              const text = await response.text();
              try {
                const data = JSON.parse(text);
                // L'API retourne un tableau de tokens
                const tokens = Array.isArray(data) ? data : (data.data || data.tokens || []);
                tokens.forEach(token => {
                  // Extraire l'adresse du token
                  const address = token.mintAddress || token.address || token.mint || token.tokenAddress;
                  if (address && address.endsWith('pump')) {
                    this.capturedTokens.add(address);
                  }
                });
                console.log(`🎯 API print-scan-leaderboard: ${tokens.length} tokens capturés (page /print-scan uniquement)`);
              } catch (e) {
                // Fallback: chercher avec regex
                const matches = text.match(/[1-9A-HJ-NP-Za-km-z]{30,43}pump/g) || [];
                matches.forEach(addr => this.capturedTokens.add(addr));
              }
            }
          }
        } catch (e) {
          // Ignorer les erreurs
        }
      });

      // Naviguer vers la page print-scan
      console.log('📄 Navigation vers stalk.fun/print-scan...');
      await this.page.goto('https://stalk.fun/print-scan', {
        waitUntil: 'domcontentloaded',
        timeout: 60000
      });

      // Attendre que la page soit vraiment chargée
      console.log('⏳ Attente du chargement complet...');
      await this.page.waitForTimeout(5000);

      // Fermer les modales en cliquant sur les boutons de fermeture
      console.log('🔄 Fermeture des popups...');

      // Essayer plusieurs fois de fermer les modales avec Escape et en cliquant
      for (let attempt = 0; attempt < 10; attempt++) {
        // Escape pour fermer
        await this.page.keyboard.press('Escape');
        await this.page.waitForTimeout(500);

        // Chercher et cliquer sur les boutons de fermeture
        try {
          const closeBtn = await this.page.$('button:has-text("×"), button:has-text("✕"), [aria-label*="close" i], [aria-label*="fermer" i], button[class*="close"]');
          if (closeBtn) {
            await closeBtn.click();
            console.log('   ✅ Bouton de fermeture cliqué');
            await this.page.waitForTimeout(500);
          }
        } catch (e) {}

        // Cliquer en dehors de la modale (en haut à gauche)
        try {
          await this.page.mouse.click(50, 50);
          await this.page.waitForTimeout(300);
        } catch (e) {}
      }

      // Attendre que le contenu charge
      await this.page.waitForTimeout(5000);

      // Debug: prendre une capture d'écran
      await this.page.screenshot({ path: './debug-stalkfun.png', fullPage: true });
      console.log('📸 Capture d\'écran sauvegardée: ./debug-stalkfun.png');

      // Extraire les tokens pump depuis le HTML de la page
      const initialTokens = await this.page.evaluate(() => {
        const pumpAddressRegex = /([1-9A-HJ-NP-Za-km-z]{30,44}pump)/g;
        const pageHtml = document.documentElement.innerHTML;
        const matches = [...pageHtml.matchAll(pumpAddressRegex)];
        const unique = [...new Set(matches.map(m => m[1]))];
        return unique;
      });

      console.log(`🎯 Tokens pump trouvés sur /print-scan: ${initialTokens.length}`);
      console.log('   ⚠️ UNIQUEMENT les tokens de la page /print-scan seront achetés');
      if (initialTokens.length > 0) {
        console.log(`   Exemples: ${initialTokens.slice(0, 3).map(a => a.slice(0,8) + '...' + a.slice(-6)).join(', ')}`);
      }

      console.log('✅ Page chargée, démarrage de la surveillance...');
      this.isRunning = true;

      // Charger les tokens existants pour ne pas les re-détecter
      await this.loadExistingTokens();

      // Lancer la boucle de scan
      this.scanLoop();

    } catch (error) {
      console.error('❌ Erreur au démarrage du scraper:', error.message);
      await this.stop();
    }
  }

  async loadExistingTokens() {
    try {
      const tradesFile = './data/trades.json';
      if (fs.existsSync(tradesFile)) {
        const data = JSON.parse(fs.readFileSync(tradesFile, 'utf8'));
        if (data.trades) {
          data.trades.forEach(t => this.knownTokens.add(t.tokenAddress));
          console.log(`📂 ${this.knownTokens.size} tokens existants chargés`);
        }
      }
    } catch (error) {
      // Ignorer
    }
  }

  async scanLoop() {
    while (this.isRunning) {
      try {
        await this.scan();
        // Attendre avant le prochain scan
        await new Promise(r => setTimeout(r, CONFIG.SCAN_INTERVAL || 10000));
      } catch (error) {
        console.error('❌ Erreur de scan:', error.message);
        // Essayer de recharger la page
        try {
          await this.page.reload({ waitUntil: 'networkidle', timeout: 30000 });
        } catch (reloadError) {
          console.error('❌ Impossible de recharger la page');
        }
        await new Promise(r => setTimeout(r, 5000));
      }
    }
  }

  async scan() {
    this.scanCount++;
    this.lastScanTime = new Date();

    if (this.scanCount % 10 === 1) {
      console.log(`🔍 Scraper scan #${this.scanCount}...`);
    }

    // Vérifier qu'on est toujours sur la bonne page
    const currentUrl = this.page.url();
    if (!currentUrl.includes('/print-scan')) {
      console.log('⚠️ Navigation vers /print-scan...');
      await this.page.goto('https://stalk.fun/print-scan', {
        waitUntil: 'domcontentloaded',
        timeout: 30000
      });
      await this.page.waitForTimeout(5000);
    }

    // Extraire les tokens pump UNIQUEMENT depuis le HTML de la page /print-scan
    // On cherche les adresses qui finissent par "pump" (tokens PumpFun)
    const tokens = await this.page.evaluate(() => {
      const results = [];
      const seen = new Set();

      // Regex pour adresses PumpFun (finissent par "pump")
      const pumpAddressRegex = /([1-9A-HJ-NP-Za-km-z]{30,44}pump)/g;

      // Extraire depuis tout le HTML de la page
      const pageHtml = document.documentElement.innerHTML;
      const matches = [...pageHtml.matchAll(pumpAddressRegex)];

      matches.forEach(match => {
        const addr = match[1];
        if (!seen.has(addr)) {
          seen.add(addr);
          results.push({
            address: addr,
            symbol: 'PRINT-SCAN',
            source: 'html-printscan'
          });
        }
      });

      return results;
    });

    // Filtrer les nouveaux tokens
    const newTokens = tokens.filter(t => !this.knownTokens.has(t.address));

    if (this.scanCount % 10 === 1) {
      console.log(`   📊 ${tokens.length} token(s) pump sur /print-scan, ${newTokens.length} nouveau(x)`);
    }

    if (newTokens.length > 0) {
      console.log(`\n🎯 Scan #${this.scanCount}: ${newTokens.length} nouveau(x) token(s) détecté(s) sur /print-scan!`);

      for (const token of newTokens) {
        this.knownTokens.add(token.address);
        console.log(`   📌 ${token.symbol}: ${token.address.slice(0, 8)}...${token.address.slice(-6)}`);

        // Écrire dans le fichier pour que le scanner principal le récupère
        fs.appendFileSync('./new-tokens.txt', token.address + '\n');

        // Callback si défini
        if (this.onNewToken) {
          this.onNewToken(token);
        }
      }
    }

    return { newTokens: newTokens.length, totalFound: tokens.length };
  }

  async stop() {
    this.isRunning = false;
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.page = null;
    }
    console.log('🛑 Scraper Playwright arrêté');
  }

  getStatus() {
    return {
      isRunning: this.isRunning,
      scanCount: this.scanCount,
      lastScanTime: this.lastScanTime,
      knownTokens: this.knownTokens.size
    };
  }
}

export const stalkFunScraper = new StalkFunScraper();

// Si exécuté directement
if (process.argv[1].includes('stalkfun-scraper')) {
  console.log('🚀 Lancement du scraper StalkFun en mode standalone...');
  stalkFunScraper.start();

  process.on('SIGINT', async () => {
    await stalkFunScraper.stop();
    process.exit(0);
  });
}
