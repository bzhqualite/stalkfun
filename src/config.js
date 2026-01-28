// Configuration du bot de simulation
export const CONFIG = {
  // Montant simulé d'achat en SOL
  BUY_AMOUNT_SOL: 0.1,

  // Intervalle de polling pour détecter les nouveaux tokens (en ms)
  SCAN_INTERVAL: 5000, // 5 secondes

  // Intervalle de mise à jour des prix (en ms)
  PRICE_UPDATE_INTERVAL: 3000, // 3 secondes (minimum recommandé pour DexScreener)

  // API endpoints
  STALKFUN_API: 'https://stalk.fun/api/print-scan-leaderboard',
  DEXSCREENER_API: 'https://api.dexscreener.com/latest/dex/tokens',

  // Port du dashboard
  DASHBOARD_PORT: 3000,

  // Fichier de sauvegarde des trades
  TRADES_FILE: './trades.json',

  // Prix approximatif du SOL en USD (mis à jour automatiquement)
  SOL_PRICE_USD: 130,

  // Clé Helius (optionnel, pour des fonctionnalités avancées)
  HELIUS_API_KEY: process.env.HELIUS_API_KEY || '',

  // ══════════════════════════════════════════════════════════════
  // STRATÉGIE TP/SL OPTIMISÉE (basée sur recommandations Grok/Padre)
  // ══════════════════════════════════════════════════════════════

  TP_SL_ENABLED: true,

  // Stop Loss Initial : DÉSACTIVÉ
  STOP_LOSS_PERCENT: -100, // -100% = désactivé (ne vendra jamais sur perte)

  // Trailing Stop : s'active une fois en profit, suit le prix à la hausse
  TRAILING_STOP: {
    ENABLED: true,
    ACTIVATION_PERCENT: 50,    // S'active quand on atteint +50%
    DISTANCE_PERCENT: 20,      // Trail à 20% en dessous du plus haut
  },

  // Take Profits progressifs (stratégie multi-niveaux)
  // sellPercent = % du bag ACTUEL (pas initial) à vendre
  TP_LEVELS: [
    { multiplier: 1.5, sellPercent: 40, name: 'Sécurité' },     // +50%: vendre 40% → sécurise gains rapides
    { multiplier: 2, sellPercent: 30, name: 'Récup mise' },     // +100%: vendre 30% → récupère la mise
    { multiplier: 3, sellPercent: 30, name: 'TP2' },            // +200%: vendre 30% du restant
    // Le reste (~30%) court avec trailing stop pour capturer les pumps
  ],

  // Bag minimum à garder pour moon potential
  MIN_BAG_PERCENT: 15,

  // ══════════════════════════════════════════════════════════════
  // RÉSUMÉ DE LA STRATÉGIE :
  // ══════════════════════════════════════════════════════════════
  // Achat: 100% (0.1 SOL = $13)
  //
  // +50% (1.5x) → Vend 40% = $7.80 encaissé, bag = 60%
  // +100% (2x) → Vend 30% du reste = $7.80, bag = 42%
  // +200% (3x) → Vend 30% du reste = $8.19, bag = 29%
  //
  // Trailing stop actif (-20% du plus haut) sur le bag restant
  // SL initial: -25% si jamais on n'atteint pas le premier TP
  //
  // Exemple sur un 5x:
  // - Total encaissé: ~$24
  // - Bag restant (29%): ~$19 à 5x
  // - Total: ~$43 sur $13 investi = +230%
  // ══════════════════════════════════════════════════════════════
};
