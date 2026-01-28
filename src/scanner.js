import fetch from 'node-fetch';
import fs from 'fs';
import { CONFIG } from './config.js';
import { storage } from './storage.js';

class TokenScanner {
  constructor() {
    this.isRunning = false;
    this.lastScanTime = null;
    this.scanCount = 0;
    this.onNewToken = null;
    this.onScanComplete = null;
    this.onError = null;
    this.watchFile = './new-tokens.txt';
  }

  // Récupère les détails d'un token via DexScreener (API gratuite)
  async fetchTokenDetails(tokenAddress) {
    try {
      const response = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${tokenAddress}`, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; TokenBot/1.0)',
        },
      });

      if (!response.ok) return null;

      const data = await response.json();

      if (data.pairs && data.pairs.length > 0) {
        // Prendre la paire Solana avec le plus de liquidité
        const solanaPairs = data.pairs.filter(p => p.chainId === 'solana');
        const pair = solanaPairs.length > 0
          ? solanaPairs.reduce((best, p) =>
            (!best || (p.liquidity?.usd || 0) > (best.liquidity?.usd || 0)) ? p : best)
          : data.pairs[0];

        return {
          token_address: tokenAddress,
          token_symbol: pair.baseToken?.symbol || 'UNKNOWN',
          token_name: pair.baseToken?.name || 'Unknown Token',
          initial_mcap: parseFloat(pair.marketCap || pair.fdv || 0),
          latest_mcap: parseFloat(pair.marketCap || pair.fdv || 0),
          solanatracker: {
            pools: [{
              price: {
                usd: parseFloat(pair.priceUsd || 0),
                quote: parseFloat(pair.priceNative || 0),
              },
            }],
          },
        };
      }

      return null;
    } catch (error) {
      return null;
    }
  }

  // Vérifie le fichier de nouveaux tokens (alimenté par le script browser)
  async checkNewTokensFile() {
    try {
      if (fs.existsSync(this.watchFile)) {
        const content = fs.readFileSync(this.watchFile, 'utf8').trim();
        if (content) {
          const addresses = content.split('\n').filter(a => a.trim().length > 0);
          // Vider le fichier après lecture
          fs.writeFileSync(this.watchFile, '');
          return addresses;
        }
      }
    } catch (error) {
      // Ignorer les erreurs
    }
    return [];
  }

  // Scrape via les données publiques de DexScreener trending
  async fetchTrendingSolanaTokens() {
    try {
      // DexScreener API pour les tokens Solana récents
      const response = await fetch('https://api.dexscreener.com/token-profiles/latest/v1', {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; TokenBot/1.0)',
        },
      });

      if (!response.ok) return [];

      const data = await response.json();

      // Filtrer pour Solana uniquement
      const solanaTokens = data.filter(t => t.chainId === 'solana').slice(0, 20);

      return solanaTokens.map(t => t.tokenAddress);
    } catch (error) {
      return [];
    }
  }

  async scan() {
    this.scanCount++;
    let newTokensCount = 0;

    // 1. Vérifier le fichier de tokens manuels
    const manualTokens = await this.checkNewTokensFile();
    for (const address of manualTokens) {
      if (!storage.isTokenKnown(address)) {
        const details = await this.fetchTokenDetails(address);
        if (details && details.solanatracker.pools[0].price.usd > 0) {
          const trade = storage.addTrade(details);
          if (trade) {
            newTokensCount++;
            if (this.onNewToken) {
              this.onNewToken(trade);
            }
          }
        }
        await new Promise(r => setTimeout(r, 300));
      }
    }

    // Note: Les tokens trending DexScreener sont désactivés
    // Les tokens viennent uniquement de l'extension Chrome ou de l'ajout manuel

    this.lastScanTime = new Date();

    if (newTokensCount > 0) {
      console.log(`\n📊 Scan #${this.scanCount}: ${newTokensCount} nouveau(x) token(s) détecté(s)`);
    }

    // Callback de scan terminé
    if (this.onScanComplete) {
      this.onScanComplete({
        scanCount: this.scanCount,
        newTokens: newTokensCount,
        totalScanned: manualTokens.length,
        tokensKnown: storage.getAllTrades().length,
      });
    }

    return { newTokens: newTokensCount, totalScanned: manualTokens.length };
  }

  async start() {
    if (this.isRunning) {
      console.log('⚠️ Scanner déjà en cours d\'exécution');
      return;
    }

    this.isRunning = true;
    console.log('🔍 Démarrage du scanner...');
    console.log(`   Intervalle de scan: ${CONFIG.SCAN_INTERVAL / 1000}s`);
    console.log(`   Montant d'achat simulé: ${CONFIG.BUY_AMOUNT_SOL} SOL`);
    console.log(`   Mode: DexScreener API + fichier manuel (${this.watchFile})`);

    // Créer le fichier de watch s'il n'existe pas
    if (!fs.existsSync(this.watchFile)) {
      fs.writeFileSync(this.watchFile, '');
    }

    // Premier scan immédiat
    await this.scan();

    // Scans périodiques
    this.scanInterval = setInterval(async () => {
      if (this.isRunning) {
        await this.scan();
      }
    }, CONFIG.SCAN_INTERVAL);
  }

  stop() {
    this.isRunning = false;
    if (this.scanInterval) {
      clearInterval(this.scanInterval);
      this.scanInterval = null;
    }
    console.log('🛑 Scanner arrêté');
  }

  // Ajouter un token manuellement via l'API
  async addToken(tokenAddress) {
    if (storage.isTokenKnown(tokenAddress)) {
      return { success: false, message: 'Token déjà connu' };
    }

    const details = await this.fetchTokenDetails(tokenAddress);
    if (!details) {
      return { success: false, message: 'Token non trouvé sur DexScreener' };
    }

    if (details.solanatracker.pools[0].price.usd <= 0) {
      return { success: false, message: 'Prix invalide' };
    }

    const trade = storage.addTrade(details);
    if (trade && this.onNewToken) {
      this.onNewToken(trade);
    }

    return { success: true, trade };
  }

  getStatus() {
    return {
      isRunning: this.isRunning,
      lastScanTime: this.lastScanTime,
      scanCount: this.scanCount,
    };
  }
}

export const scanner = new TokenScanner();
