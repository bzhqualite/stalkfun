// Scraper Playwright pour stalk.fun/print-scan
import { chromium } from 'playwright';
import fetch from 'node-fetch';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BOT_URL = 'http://localhost:3000';
const SCAN_INTERVAL = 3000; // 3 secondes
const SESSION_FILE = path.join(__dirname, '../session-data');

// Envoyer un log au dashboard
async function sendLog(level, message) {
  try {
    await fetch(`${BOT_URL}/api/log`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ level, message }),
    });
  } catch (e) {
    // Ignorer si le serveur n'est pas disponible
  }
  // Aussi afficher dans la console locale
  const icons = { info: 'ℹ️', success: '✅', warning: '⚠️', error: '❌', trade: '💰' };
  console.log(`${icons[level] || '•'} ${message}`);
}

// Envoyer le statut du scraper
async function sendScraperStatus(status) {
  try {
    await fetch(`${BOT_URL}/api/scraper-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(status),
    });
  } catch (e) {
    // Ignorer
  }
}

class StalkFunScraper {
  constructor() {
    this.browser = null;
    this.page = null;
    this.knownTokens = new Set();
    this.isRunning = false;
    this.stats = { sent: 0, errors: 0, scans: 0 };
  }

  async init() {
    await sendLog('info', 'Démarrage du scraper Playwright...');

    // Vérifier si une session existe
    const hasSession = fs.existsSync(SESSION_FILE);

    if (hasSession) {
      await sendLog('info', 'Session existante trouvée, mode headless');
    } else {
      await sendLog('warning', 'Première connexion - Ouvrez Chrome et connectez-vous');
    }

    // Lancer le navigateur
    this.browser = await chromium.launchPersistentContext(SESSION_FILE, {
      headless: hasSession, // Visible seulement la première fois
      viewport: { width: 1280, height: 800 },
      args: ['--disable-blink-features=AutomationControlled'],
    });

    this.page = await this.browser.newPage();

    // Aller sur print-scan
    await sendLog('info', 'Navigation vers stalk.fun/print-scan...');
    try {
      await this.page.goto('https://stalk.fun/print-scan', {
        waitUntil: 'domcontentloaded',
        timeout: 30000
      });
      await sendLog('success', 'Page chargée (DOM)');
    } catch (e) {
      await sendLog('warning', `Timeout navigation: ${e.message}`);
    }

    // Attendre que la page soit chargée
    await sendLog('info', 'Attente du chargement complet...');
    await this.page.waitForTimeout(5000);

    // Vérifier si connecté (chercher des éléments de login)
    const pageContent = await this.page.content();

    if (!hasSession) {
      await sendLog('warning', 'En attente de connexion manuelle...');

      // Attendre que des tokens apparaissent (signe qu'on est connecté)
      let attempts = 0;
      const maxAttempts = 60; // 2 minutes max

      while (attempts < maxAttempts) {
        await this.page.waitForTimeout(2000);
        const tokens = await this.extractTokens();

        if (tokens.length > 0) {
          await sendLog('success', 'Connexion détectée ! Session sauvegardée');
          break;
        }

        attempts++;
        if (attempts % 5 === 0) {
          await sendLog('info', `Toujours en attente... (${attempts * 2}s)`);
        }
      }

      if (attempts >= maxAttempts) {
        await sendLog('warning', 'Timeout - Continuons quand même...');
      }
    }

    // Scanner initial - marquer les tokens existants
    const initialTokens = await this.extractTokens();
    initialTokens.forEach(t => this.knownTokens.add(t));
    await sendLog('info', `${initialTokens.length} token(s) existant(s) détecté(s)`);

    return true;
  }

  async extractTokens() {
    const tokens = await this.page.evaluate(() => {
      const addresses = [];
      document.querySelectorAll('a[href*="/trading/"]').forEach(link => {
        const match = link.href.match(/\/trading\/([A-Za-z0-9]{32,50})/);
        if (match && match[1]) {
          addresses.push(match[1]);
        }
      });
      return [...new Set(addresses)];
    });
    return tokens;
  }

  async sendTokenToBot(tokenAddress) {
    try {
      const response = await fetch(`${BOT_URL}/api/add-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tokenAddress }),
      });

      if (response.ok) {
        const data = await response.json();
        if (data.success) {
          this.stats.sent++;
          const symbol = data.trade?.tokenSymbol || 'UNKNOWN';
          await sendLog('trade', `ACHAT: ${symbol} (${tokenAddress.slice(0, 8)}...)`);
          return true;
        } else {
          await sendLog('info', `Token ignoré: ${data.message}`);
        }
      } else {
        this.stats.errors++;
        await sendLog('error', `Erreur HTTP: ${response.status}`);
      }
    } catch (error) {
      this.stats.errors++;
      await sendLog('error', `Bot non accessible: ${error.message}`);
    }
    return false;
  }

  async scan() {
    this.stats.scans++;

    try {
      // Vérifier si la page est toujours valide
      const url = this.page.url();
      if (!url.includes('stalk.fun')) {
        await sendLog('warning', 'Reconnexion à stalk.fun...');
        await this.page.goto('https://stalk.fun/print-scan', {
          waitUntil: 'networkidle',
          timeout: 30000
        });
      }

      const tokens = await this.extractTokens();
      const newTokens = tokens.filter(t => !this.knownTokens.has(t));

      // Log de debug à chaque scan
      await sendLog('info', `Scan #${this.stats.scans} - ${tokens.length} tokens sur page, ${this.knownTokens.size} connus, ${newTokens.length} nouveaux`);

      // Envoyer le statut à chaque scan
      await sendScraperStatus({
        isRunning: this.isRunning,
        tokensKnown: this.knownTokens.size,
        tokensSent: this.stats.sent,
        scans: this.stats.scans
      });

      if (newTokens.length > 0) {
        await sendLog('success', `🆕 ${newTokens.length} nouveau(x) token(s) détecté(s)!`);

        for (const token of newTokens) {
          this.knownTokens.add(token);
          await this.sendTokenToBot(token);
          await new Promise(r => setTimeout(r, 500));
        }
      }
    } catch (error) {
      await sendLog('error', `Erreur de scan: ${error.message}`);

      // Tenter de recharger la page
      try {
        await this.page.reload({ waitUntil: 'networkidle', timeout: 30000 });
        await sendLog('info', 'Page rechargée');
      } catch (e) {
        await sendLog('error', 'Impossible de recharger la page');
      }
    }
  }

  async start() {
    if (this.isRunning) return;

    this.isRunning = true;
    await sendLog('success', `Surveillance démarrée (intervalle: ${SCAN_INTERVAL / 1000}s)`);
    await sendScraperStatus({
      isRunning: true,
      tokensKnown: this.knownTokens.size,
      tokensSent: 0,
      scans: 0
    });

    // Boucle de scan
    while (this.isRunning) {
      await this.scan();
      await new Promise(r => setTimeout(r, SCAN_INTERVAL));
    }
  }

  async stop() {
    this.isRunning = false;
    await sendLog('warning', 'Arrêt du scraper...');
    await sendScraperStatus({ isRunning: false, tokensKnown: 0, tokensSent: 0, scans: 0 });

    if (this.browser) {
      await this.browser.close();
    }

    console.log(`\n📊 Statistiques finales:`);
    console.log(`   Scans effectués: ${this.stats.scans}`);
    console.log(`   Tokens envoyés: ${this.stats.sent}`);
    console.log(`   Erreurs: ${this.stats.errors}`);
  }
}

// Main
const scraper = new StalkFunScraper();

// Gestion de l'arrêt propre
process.on('SIGINT', async () => {
  await scraper.stop();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await scraper.stop();
  process.exit(0);
});

// Démarrage
(async () => {
  try {
    await scraper.init();
    await scraper.start();
  } catch (error) {
    console.error('❌ Erreur fatale:', error);
    await scraper.stop();
    process.exit(1);
  }
})();
