import fetch from 'node-fetch';
import { CONFIG } from './config.js';
import { storage } from './storage.js';

class PriceTracker {
  constructor() {
    this.isRunning = false;
    this.updateCount = 0;
    this.onPriceUpdate = null;
    this.onTradeSold = null; // Callback quand un trade est vendu complètement (SL)
    this.onPartialSell = null; // Callback quand une vente partielle (TP progressif)
  }

  // Utilise DexScreener API (gratuit, pas de clé requise)
  async fetchPriceFromDexScreener(tokenAddress) {
    try {
      const response = await fetch(`${CONFIG.DEXSCREENER_API}/${tokenAddress}`, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; PriceTracker/1.0)',
        },
      });

      if (!response.ok) {
        return null;
      }

      const data = await response.json();

      if (data.pairs && data.pairs.length > 0) {
        // Prendre la paire avec le plus de liquidité
        const pair = data.pairs.reduce((best, p) =>
          (!best || (p.liquidity?.usd || 0) > (best.liquidity?.usd || 0)) ? p : best
        );

        return {
          price: parseFloat(pair.priceUsd || 0),
          mcap: parseFloat(pair.marketCap || pair.fdv || 0),
          liquidity: parseFloat(pair.liquidity?.usd || 0),
          volume24h: parseFloat(pair.volume?.h24 || 0),
          priceChange24h: parseFloat(pair.priceChange?.h24 || 0),
        };
      }

      return null;
    } catch (error) {
      // Silencieusement ignorer les erreurs de prix individuelles
      return null;
    }
  }

  // Batch update - met à jour plusieurs tokens à la fois
  async fetchPricesFromDexScreener(tokenAddresses) {
    const results = {};

    // DexScreener permet de requêter plusieurs tokens (jusqu'à ~30 par requête)
    const batchSize = 30;
    const batches = [];

    for (let i = 0; i < tokenAddresses.length; i += batchSize) {
      batches.push(tokenAddresses.slice(i, i + batchSize));
    }

    for (const batch of batches) {
      try {
        const addresses = batch.join(',');
        const response = await fetch(`${CONFIG.DEXSCREENER_API}/${addresses}`, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; PriceTracker/1.0)',
          },
        });

        if (response.ok) {
          const data = await response.json();

          if (data.pairs) {
            // Grouper par token address
            const pairsByToken = {};
            for (const pair of data.pairs) {
              const addr = pair.baseToken?.address;
              if (addr) {
                if (!pairsByToken[addr]) {
                  pairsByToken[addr] = [];
                }
                pairsByToken[addr].push(pair);
              }
            }

            // Prendre la meilleure paire pour chaque token
            for (const [addr, pairs] of Object.entries(pairsByToken)) {
              const bestPair = pairs.reduce((best, p) =>
                (!best || (p.liquidity?.usd || 0) > (best.liquidity?.usd || 0)) ? p : best
              );

              results[addr] = {
                price: parseFloat(bestPair.priceUsd || 0),
                mcap: parseFloat(bestPair.marketCap || bestPair.fdv || 0),
                liquidity: parseFloat(bestPair.liquidity?.usd || 0),
                volume24h: parseFloat(bestPair.volume?.h24 || 0),
                priceChange24h: parseFloat(bestPair.priceChange?.h24 || 0),
              };
            }
          }
        }

        // Petit délai entre les batches pour éviter le rate limiting
        if (batches.length > 1) {
          await new Promise(r => setTimeout(r, 500));
        }
      } catch (error) {
        console.error('Erreur batch DexScreener:', error.message);
      }
    }

    return results;
  }

  // Met à jour le prix du SOL
  async updateSolPrice() {
    try {
      const response = await fetch('https://api.dexscreener.com/latest/dex/tokens/So11111111111111111111111111111111111111112');
      if (response.ok) {
        const data = await response.json();
        if (data.pairs && data.pairs.length > 0) {
          const solPrice = parseFloat(data.pairs[0].priceUsd || CONFIG.SOL_PRICE_USD);
          storage.updateSolPrice(solPrice);
          return solPrice;
        }
      }
    } catch (error) {
      // Ignorer silencieusement
    }
    return CONFIG.SOL_PRICE_USD;
  }

  async updateAllPrices() {
    this.updateCount++;
    const activeTrades = storage.getActiveTrades();

    if (activeTrades.length === 0) {
      return { updated: 0, failed: 0 };
    }

    // Mise à jour du prix SOL
    await this.updateSolPrice();

    // Récupérer tous les prix en batch
    const tokenAddresses = activeTrades.map(t => t.tokenAddress);
    const prices = await this.fetchPricesFromDexScreener(tokenAddresses);

    let updated = 0;
    let failed = 0;

    for (const trade of activeTrades) {
      const priceData = prices[trade.tokenAddress];

      if (priceData && priceData.price > 0) {
        const updatedTrade = storage.updateTradePrice(
          trade.tokenAddress,
          priceData.price,
          priceData.mcap
        );

        if (updatedTrade) {
          // Vérifier TP/SL si activé
          if (CONFIG.TP_SL_ENABLED) {
            const result = this.checkTPSL(updatedTrade);
            if (result) {
              if (result.type === 'sold' && this.onTradeSold) {
                this.onTradeSold(result.trade);
                continue; // Passer au trade suivant
              } else if (result.type === 'partial' && this.onPartialSell) {
                this.onPartialSell(result);
                // On continue avec le trade (pas de continue)
              } else if (result.type === 'trailingActivated' && this.onPartialSell) {
                // Utilise onPartialSell pour notifier l'activation du trailing
                this.onPartialSell(result);
              }
            }
          }

          if (this.onPriceUpdate) {
            this.onPriceUpdate(updatedTrade);
          }
        }
        updated++;
      } else {
        failed++;
      }
    }

    if (updated > 0) {
      const stats = storage.getStats();
      const pnlColor = stats.totalPnlUSD >= 0 ? '\x1b[32m' : '\x1b[31m';
      const resetColor = '\x1b[0m';

      console.log(`\n📈 Mise à jour #${this.updateCount}: ${updated} prix mis à jour`);
      console.log(`   PnL Total: ${pnlColor}$${stats.totalPnlUSD.toFixed(2)} (${stats.totalPnlPercent.toFixed(2)}%)${resetColor}`);
      console.log(`   Wins: ${stats.winCount} | Losses: ${stats.lossCount}`);
    }

    return { updated, failed };
  }

  async start() {
    if (this.isRunning) {
      console.log('⚠️ Tracker de prix déjà en cours');
      return;
    }

    this.isRunning = true;
    console.log('📈 Démarrage du tracker de prix...');
    console.log(`   Intervalle de mise à jour: ${CONFIG.PRICE_UPDATE_INTERVAL / 1000}s`);
    console.log(`   API: DexScreener (gratuit)`);

    // Première mise à jour immédiate
    await this.updateAllPrices();

    // Mises à jour périodiques
    this.updateInterval = setInterval(async () => {
      if (this.isRunning) {
        await this.updateAllPrices();
      }
    }, CONFIG.PRICE_UPDATE_INTERVAL);
  }

  stop() {
    this.isRunning = false;
    if (this.updateInterval) {
      clearInterval(this.updateInterval);
      this.updateInterval = null;
    }
    console.log('🛑 Tracker de prix arrêté');
  }

  getStatus() {
    return {
      isRunning: this.isRunning,
      updateCount: this.updateCount,
      tpslEnabled: CONFIG.TP_SL_ENABLED,
      tpLevels: CONFIG.TP_LEVELS,
      stopLossPercent: CONFIG.STOP_LOSS_PERCENT,
      minBagPercent: CONFIG.MIN_BAG_PERCENT,
    };
  }

  // Vérifier si le trade atteint le TP ou SL
  checkTPSL(trade) {
    const multiplier = trade.buyPrice > 0 ? trade.currentPrice / trade.buyPrice : 1;
    const pnlPercent = trade.pnlPercent;

    // 1. Stop Loss initial atteint (avant activation trailing) - vendre TOUT
    if (!trade.trailingStopActive && pnlPercent <= CONFIG.STOP_LOSS_PERCENT) {
      console.log(`\n🛑 STOP LOSS DÉCLENCHÉ pour ${trade.tokenSymbol}!`);
      console.log(`   Multiplicateur: ${multiplier.toFixed(2)}x`);
      console.log(`   PnL: ${pnlPercent.toFixed(2)}% (seuil: ${CONFIG.STOP_LOSS_PERCENT}%)`);
      const soldTrade = storage.sellTrade(trade.tokenAddress, 'sl');
      return { type: 'sold', trade: soldTrade };
    }

    // 2. Vérifier les niveaux de TP progressifs
    const nextLevel = storage.getNextTPLevel(trade);
    if (nextLevel) {
      console.log(`\n🎯 ${nextLevel.name.toUpperCase()} ATTEINT pour ${trade.tokenSymbol}!`);
      console.log(`   Multiplicateur: ${multiplier.toFixed(2)}x (seuil: ${nextLevel.multiplier}x)`);

      const result = storage.partialSell(
        trade.tokenAddress,
        nextLevel.sellPercent,
        nextLevel.name,
        multiplier
      );

      if (result) {
        return {
          type: 'partial',
          trade: result.trade,
          sellInfo: result.sellInfo,
          level: nextLevel
        };
      }
    }

    // 3. Gestion du Trailing Stop
    if (CONFIG.TRAILING_STOP.ENABLED) {
      // Activer le trailing stop si on atteint le seuil d'activation
      if (!trade.trailingStopActive && pnlPercent >= CONFIG.TRAILING_STOP.ACTIVATION_PERCENT) {
        storage.activateTrailingStop(trade.tokenAddress);
        return {
          type: 'trailingActivated',
          trade: storage.getTradeByAddress(trade.tokenAddress)
        };
      }

      // Si trailing stop actif, mettre à jour et vérifier le déclenchement
      if (trade.trailingStopActive) {
        // Mettre à jour le trailing stop (suit le prix vers le haut)
        storage.updateTrailingStop(trade.tokenAddress);
        const updatedTrade = storage.getTradeByAddress(trade.tokenAddress);

        // Vérifier si le trailing stop est déclenché
        if (storage.checkTrailingStopTrigger(updatedTrade)) {
          console.log(`\n🔄 TRAILING STOP DÉCLENCHÉ pour ${updatedTrade.tokenSymbol}!`);
          console.log(`   Prix actuel: $${updatedTrade.currentPrice.toFixed(10)}`);
          console.log(`   Stop price: $${updatedTrade.trailingStopPrice.toFixed(10)}`);
          console.log(`   Plus haut atteint: $${updatedTrade.trailingStopHighest.toFixed(10)}`);

          const soldTrade = storage.sellTrade(trade.tokenAddress, 'trailing');
          return { type: 'sold', trade: soldTrade, reason: 'trailing' };
        }
      }
    }

    return null;
  }
}

export const priceTracker = new PriceTracker();
