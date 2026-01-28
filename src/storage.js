import fs from 'fs';
import { CONFIG } from './config.js';

// Structure d'un trade simulé
// {
//   id: string,
//   tokenAddress: string,
//   tokenSymbol: string,
//   tokenName: string,
//   buyPrice: number,        // Prix en USD au moment de l'achat
//   buyPriceSOL: number,     // Prix en SOL
//   currentPrice: number,    // Prix actuel en USD
//   buyAmountSOL: number,    // Montant investi en SOL
//   buyAmountUSD: number,    // Montant investi en USD
//   tokensReceived: number,  // Nombre de tokens reçus
//   currentValueUSD: number, // Valeur actuelle en USD
//   pnlUSD: number,          // Profit/Perte en USD
//   pnlPercent: number,      // Profit/Perte en %
//   buyTimestamp: Date,      // Date d'achat
//   initialMcap: number,     // Market cap initial
//   currentMcap: number,     // Market cap actuel
//   highestPrice: number,    // Prix le plus haut atteint
//   highestMultiplier: number, // Plus haut multiplicateur
//   status: 'active' | 'sold',
//   soldReason: 'tp' | 'sl' | 'manual' | null, // Raison de la vente
//   soldAt: Date | null,        // Date de vente
//   soldPrice: number | null,   // Prix de vente
//   soldPnlPercent: number | null, // PnL final
//
//   // Nouveaux champs pour ventes progressives
//   initialTokens: number,      // Tokens initiaux (pour calcul du bag restant)
//   tpLevelsHit: string[],      // Liste des niveaux TP atteints
//   partialSells: [],           // Historique des ventes partielles
//   totalSoldUSD: number,       // Total vendu en USD
//   remainingBagPercent: number, // % du bag initial restant
//
//   // Trailing Stop
//   trailingStopActive: boolean,   // Trailing stop activé?
//   trailingStopPrice: number,     // Prix de déclenchement du trailing
//   trailingStopHighest: number,   // Plus haut depuis activation
// }

class TradeStorage {
  constructor() {
    this.trades = [];
    this.knownTokens = new Set();
    this.solPrice = CONFIG.SOL_PRICE_USD;
    this.stats = {
      totalInvestedSOL: 0,
      totalInvestedUSD: 0,
      totalCurrentValueUSD: 0,
      totalPnlUSD: 0,
      totalPnlPercent: 0,
      winCount: 0,
      lossCount: 0,
      bestTrade: null,
      worstTrade: null,
    };
    this.loadTrades();
  }

  loadTrades() {
    try {
      if (fs.existsSync(CONFIG.TRADES_FILE)) {
        const data = JSON.parse(fs.readFileSync(CONFIG.TRADES_FILE, 'utf8'));
        this.trades = data.trades || [];
        this.knownTokens = new Set(data.knownTokens || []);
        this.solPrice = data.solPrice || CONFIG.SOL_PRICE_USD;
        console.log(`📂 Chargé ${this.trades.length} trades depuis le fichier`);
      }
    } catch (error) {
      console.error('Erreur lors du chargement des trades:', error.message);
    }
  }

  saveTrades() {
    try {
      const data = {
        trades: this.trades,
        knownTokens: Array.from(this.knownTokens),
        solPrice: this.solPrice,
        lastUpdate: new Date().toISOString(),
      };
      fs.writeFileSync(CONFIG.TRADES_FILE, JSON.stringify(data, null, 2));
    } catch (error) {
      console.error('Erreur lors de la sauvegarde des trades:', error.message);
    }
  }

  isTokenKnown(tokenAddress) {
    return this.knownTokens.has(tokenAddress);
  }

  addTrade(tokenData) {
    if (this.isTokenKnown(tokenData.token_address)) {
      return null;
    }

    const buyPriceUSD = parseFloat(tokenData.solanatracker?.pools?.[0]?.price?.usd || 0);
    const buyPriceSOL = parseFloat(tokenData.solanatracker?.pools?.[0]?.price?.quote || 0);
    const buyAmountUSD = CONFIG.BUY_AMOUNT_SOL * this.solPrice;
    const tokensReceived = buyPriceUSD > 0 ? buyAmountUSD / buyPriceUSD : 0;

    const trade = {
      id: `trade_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      tokenAddress: tokenData.token_address,
      tokenSymbol: tokenData.token_symbol || 'UNKNOWN',
      tokenName: tokenData.token_name || 'Unknown Token',
      buyPrice: buyPriceUSD,
      buyPriceSOL: buyPriceSOL,
      currentPrice: buyPriceUSD,
      buyAmountSOL: CONFIG.BUY_AMOUNT_SOL,
      buyAmountUSD: buyAmountUSD,
      tokensReceived: tokensReceived,
      currentValueUSD: buyAmountUSD,
      pnlUSD: 0,
      pnlPercent: 0,
      buyTimestamp: new Date().toISOString(),
      initialMcap: parseFloat(tokenData.initial_mcap || 0),
      currentMcap: parseFloat(tokenData.latest_mcap || tokenData.initial_mcap || 0),
      highestPrice: buyPriceUSD,
      highestMultiplier: 1,
      status: 'active',
      source: 'print-scan',
      priceHistory: [{
        timestamp: new Date().toISOString(),
        price: buyPriceUSD,
        multiplier: 1
      }],
      // Champs pour ventes progressives
      initialTokens: tokensReceived,
      tpLevelsHit: [],
      partialSells: [],
      totalSoldUSD: 0,
      remainingBagPercent: 100,
      // Trailing stop
      trailingStopActive: false,
      trailingStopPrice: null,
      trailingStopHighest: null,
    };

    this.trades.push(trade);
    this.knownTokens.add(tokenData.token_address);
    this.saveTrades();
    this.updateStats();

    console.log(`\n🟢 NOUVEAU TRADE SIMULÉ:`);
    console.log(`   Token: ${trade.tokenSymbol} (${trade.tokenName})`);
    console.log(`   Adresse: ${trade.tokenAddress}`);
    console.log(`   Prix d'achat: $${trade.buyPrice.toFixed(10)}`);
    console.log(`   Tokens reçus: ${trade.tokensReceived.toLocaleString()}`);
    console.log(`   Montant investi: ${trade.buyAmountSOL} SOL ($${trade.buyAmountUSD.toFixed(2)})`);
    console.log(`   Market Cap: $${trade.initialMcap.toLocaleString()}`);

    return trade;
  }

  updateTradePrice(tokenAddress, newPrice, newMcap = null) {
    const trade = this.trades.find(t => t.tokenAddress === tokenAddress && t.status === 'active');
    if (!trade || !newPrice || newPrice <= 0) return null;

    trade.currentPrice = newPrice;
    trade.currentValueUSD = trade.tokensReceived * newPrice;
    trade.pnlUSD = trade.currentValueUSD - trade.buyAmountUSD;
    trade.pnlPercent = trade.buyAmountUSD > 0
      ? ((trade.currentValueUSD - trade.buyAmountUSD) / trade.buyAmountUSD) * 100
      : 0;

    if (newPrice > trade.highestPrice) {
      trade.highestPrice = newPrice;
      trade.highestMultiplier = trade.buyPrice > 0 ? newPrice / trade.buyPrice : 1;
    }

    if (newMcap) {
      trade.currentMcap = newMcap;
    }

    // Ajouter à l'historique des prix
    if (!trade.priceHistory) {
      trade.priceHistory = [];
    }
    const multiplier = trade.buyPrice > 0 ? newPrice / trade.buyPrice : 1;
    trade.priceHistory.push({
      timestamp: new Date().toISOString(),
      price: newPrice,
      multiplier: multiplier
    });
    // Garder max 360 points (1h à 10s d'intervalle)
    if (trade.priceHistory.length > 360) {
      trade.priceHistory = trade.priceHistory.slice(-360);
    }

    this.saveTrades();
    this.updateStats();
    return trade;
  }

  updateStats() {
    const activeTrades = this.trades.filter(t => t.status === 'active');

    this.stats.totalInvestedSOL = activeTrades.reduce((sum, t) => sum + t.buyAmountSOL, 0);
    this.stats.totalInvestedUSD = activeTrades.reduce((sum, t) => sum + t.buyAmountUSD, 0);
    this.stats.totalCurrentValueUSD = activeTrades.reduce((sum, t) => sum + t.currentValueUSD, 0);
    this.stats.totalPnlUSD = this.stats.totalCurrentValueUSD - this.stats.totalInvestedUSD;
    this.stats.totalPnlPercent = this.stats.totalInvestedUSD > 0
      ? (this.stats.totalPnlUSD / this.stats.totalInvestedUSD) * 100
      : 0;

    this.stats.winCount = activeTrades.filter(t => t.pnlPercent > 0).length;
    this.stats.lossCount = activeTrades.filter(t => t.pnlPercent <= 0).length;

    if (activeTrades.length > 0) {
      this.stats.bestTrade = activeTrades.reduce((best, t) =>
        !best || t.pnlPercent > best.pnlPercent ? t : best, null);
      this.stats.worstTrade = activeTrades.reduce((worst, t) =>
        !worst || t.pnlPercent < worst.pnlPercent ? t : worst, null);
    }
  }

  getActiveTrades() {
    return this.trades.filter(t => t.status === 'active');
  }

  getAllTrades() {
    return this.trades;
  }

  getStats() {
    this.updateStats();
    return this.stats;
  }

  getTradeByAddress(tokenAddress) {
    return this.trades.find(t => t.tokenAddress === tokenAddress);
  }

  updateSolPrice(price) {
    this.solPrice = price;
  }

  clearAllTrades() {
    this.trades = [];
    this.knownTokens.clear();
    this.saveTrades();
    this.updateStats();
    console.log('🗑️ Tous les trades ont été supprimés');
  }

  // Vendre un trade (TP/SL ou manuel)
  sellTrade(tokenAddress, reason = 'manual') {
    const trade = this.trades.find(t => t.tokenAddress === tokenAddress && t.status === 'active');
    if (!trade) return null;

    trade.status = 'sold';
    trade.soldReason = reason;
    trade.soldAt = new Date().toISOString();
    trade.soldPrice = trade.currentPrice;
    trade.soldPnlPercent = trade.pnlPercent;

    const reasonLabels = {
      tp: '🎯 TAKE PROFIT',
      sl: '🛑 STOP LOSS',
      trailing: '🔄 TRAILING STOP',
      manual: '✋ VENTE MANUELLE'
    };

    console.log(`\n${reasonLabels[reason] || '💰 VENTE'}:`);
    console.log(`   Token: ${trade.tokenSymbol}`);
    console.log(`   PnL: ${trade.pnlPercent >= 0 ? '+' : ''}${trade.pnlPercent.toFixed(2)}%`);
    console.log(`   Valeur finale: $${trade.currentValueUSD.toFixed(2)}`);

    this.saveTrades();
    this.updateStats();
    return trade;
  }

  // Obtenir les trades vendus
  getSoldTrades() {
    return this.trades.filter(t => t.status === 'sold');
  }

  // Vente partielle (pour TP progressifs)
  partialSell(tokenAddress, sellPercent, levelName, multiplier) {
    const trade = this.trades.find(t => t.tokenAddress === tokenAddress && t.status === 'active');
    if (!trade) return null;

    // Calculer combien de tokens vendre
    const tokensToSell = trade.tokensReceived * (sellPercent / 100);
    const valueToSell = tokensToSell * trade.currentPrice;

    // Mettre à jour le trade
    trade.tokensReceived -= tokensToSell;
    trade.totalSoldUSD = (trade.totalSoldUSD || 0) + valueToSell;
    trade.remainingBagPercent = (trade.tokensReceived / trade.initialTokens) * 100;

    // Ajouter le niveau TP atteint
    if (!trade.tpLevelsHit) trade.tpLevelsHit = [];
    trade.tpLevelsHit.push(levelName);

    // Enregistrer la vente partielle
    if (!trade.partialSells) trade.partialSells = [];
    trade.partialSells.push({
      timestamp: new Date().toISOString(),
      level: levelName,
      multiplier: multiplier,
      tokensSold: tokensToSell,
      valueSoldUSD: valueToSell,
      percentSold: sellPercent,
      remainingBagPercent: trade.remainingBagPercent,
    });

    // Recalculer la valeur actuelle
    trade.currentValueUSD = trade.tokensReceived * trade.currentPrice;
    trade.pnlUSD = trade.currentValueUSD + trade.totalSoldUSD - trade.buyAmountUSD;
    trade.pnlPercent = trade.buyAmountUSD > 0
      ? ((trade.currentValueUSD + trade.totalSoldUSD - trade.buyAmountUSD) / trade.buyAmountUSD) * 100
      : 0;

    console.log(`\n💰 VENTE PARTIELLE - ${levelName}:`);
    console.log(`   Token: ${trade.tokenSymbol} @ ${multiplier.toFixed(1)}x`);
    console.log(`   Vendu: ${sellPercent}% = $${valueToSell.toFixed(2)}`);
    console.log(`   Bag restant: ${trade.remainingBagPercent.toFixed(1)}%`);
    console.log(`   Total encaissé: $${trade.totalSoldUSD.toFixed(2)}`);

    this.saveTrades();
    this.updateStats();

    return {
      trade,
      sellInfo: trade.partialSells[trade.partialSells.length - 1]
    };
  }

  // Vérifier quel niveau TP doit être déclenché
  getNextTPLevel(trade) {
    if (!trade || trade.status !== 'active') return null;

    const multiplier = trade.buyPrice > 0 ? trade.currentPrice / trade.buyPrice : 1;
    const hitLevels = trade.tpLevelsHit || [];

    for (const level of CONFIG.TP_LEVELS) {
      // Si ce niveau n'a pas encore été atteint et le multiplicateur est suffisant
      if (!hitLevels.includes(level.name) && multiplier >= level.multiplier) {
        // Vérifier qu'on garde le bag minimum
        const currentBagPercent = trade.remainingBagPercent || 100;
        const afterSellPercent = currentBagPercent * (1 - level.sellPercent / 100);

        if (afterSellPercent >= CONFIG.MIN_BAG_PERCENT) {
          return level;
        }
      }
    }
    return null;
  }

  // Activer le trailing stop sur un trade
  activateTrailingStop(tokenAddress) {
    const trade = this.trades.find(t => t.tokenAddress === tokenAddress && t.status === 'active');
    if (!trade || trade.trailingStopActive) return null;

    trade.trailingStopActive = true;
    trade.trailingStopHighest = trade.currentPrice;
    trade.trailingStopPrice = trade.currentPrice * (1 - CONFIG.TRAILING_STOP.DISTANCE_PERCENT / 100);

    console.log(`\n🔄 TRAILING STOP ACTIVÉ pour ${trade.tokenSymbol}:`);
    console.log(`   Prix actuel: $${trade.currentPrice.toFixed(10)}`);
    console.log(`   Stop price: $${trade.trailingStopPrice.toFixed(10)} (-${CONFIG.TRAILING_STOP.DISTANCE_PERCENT}%)`);

    this.saveTrades();
    return trade;
  }

  // Mettre à jour le trailing stop (appelé à chaque mise à jour de prix)
  updateTrailingStop(tokenAddress) {
    const trade = this.trades.find(t => t.tokenAddress === tokenAddress && t.status === 'active');
    if (!trade || !trade.trailingStopActive) return null;

    // Si le prix monte, on remonte le trailing stop
    if (trade.currentPrice > trade.trailingStopHighest) {
      trade.trailingStopHighest = trade.currentPrice;
      trade.trailingStopPrice = trade.currentPrice * (1 - CONFIG.TRAILING_STOP.DISTANCE_PERCENT / 100);
      this.saveTrades();
    }

    return trade;
  }

  // Vérifier si le trailing stop doit être déclenché
  checkTrailingStopTrigger(trade) {
    if (!trade || !trade.trailingStopActive) return false;
    return trade.currentPrice <= trade.trailingStopPrice;
  }
}

export const storage = new TradeStorage();
