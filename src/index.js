import { CONFIG } from './config.js';
import { storage } from './storage.js';
import { scanner } from './scanner.js';
import { priceTracker } from './price-tracker.js';
import { startDashboardServer } from './dashboard-server.js';
import { stalkFunScraper } from './stalkfun-scraper.js';

console.log(`
╔═══════════════════════════════════════════════════════════╗
║                                                           ║
║   ███████╗████████╗ █████╗ ██╗     ██╗  ██╗              ║
║   ██╔════╝╚══██╔══╝██╔══██╗██║     ██║ ██╔╝              ║
║   ███████╗   ██║   ███████║██║     █████╔╝               ║
║   ╚════██║   ██║   ██╔══██║██║     ██╔═██╗               ║
║   ███████║   ██║   ██║  ██║███████╗██║  ██╗              ║
║   ╚══════╝   ╚═╝   ╚═╝  ╚═╝╚══════╝╚═╝  ╚═╝              ║
║                                                           ║
║   🎮 Simulateur de Trading - Print Scan                   ║
║                                                           ║
╚═══════════════════════════════════════════════════════════╝
`);

console.log('📋 Configuration:');
console.log(`   • Montant d'achat simulé: ${CONFIG.BUY_AMOUNT_SOL} SOL`);
console.log(`   • Intervalle de scan: ${CONFIG.SCAN_INTERVAL / 1000} secondes`);
console.log(`   • Intervalle de mise à jour des prix: ${CONFIG.PRICE_UPDATE_INTERVAL / 1000} secondes`);
console.log(`   • Port du dashboard: ${CONFIG.DASHBOARD_PORT}`);
console.log('');

// État initial
const existingTrades = storage.getAllTrades();
if (existingTrades.length > 0) {
  console.log(`📂 ${existingTrades.length} trade(s) existant(s) chargé(s)`);
  const stats = storage.getStats();
  console.log(`   PnL actuel: $${stats.totalPnlUSD.toFixed(2)} (${stats.totalPnlPercent.toFixed(2)}%)`);
}

// Gestion de l'arrêt propre
process.on('SIGINT', async () => {
  console.log('\n\n🛑 Arrêt du bot...');
  scanner.stop();
  priceTracker.stop();
  await stalkFunScraper.stop();

  const stats = storage.getStats();
  console.log('\n📊 Résumé final:');
  console.log(`   Trades: ${storage.getAllTrades().length}`);
  console.log(`   Total investi: ${stats.totalInvestedSOL.toFixed(2)} SOL ($${stats.totalInvestedUSD.toFixed(2)})`);
  console.log(`   Valeur actuelle: $${stats.totalCurrentValueUSD.toFixed(2)}`);
  console.log(`   PnL: $${stats.totalPnlUSD.toFixed(2)} (${stats.totalPnlPercent.toFixed(2)}%)`);
  console.log(`   Wins: ${stats.winCount} | Losses: ${stats.lossCount}`);

  process.exit(0);
});

// Démarrage
async function main() {
  try {
    // Démarrer le dashboard
    await startDashboardServer();

    // Démarrer le scanner
    await scanner.start();

    // Démarrer le tracker de prix
    await priceTracker.start();

    // Démarrer le scraper Playwright pour stalk.fun
    console.log('\n🌐 Démarrage du scraper stalk.fun...');
    await stalkFunScraper.start();

    console.log('\n✅ Bot démarré avec succès!');
    console.log('   Appuyez sur Ctrl+C pour arrêter.\n');

  } catch (error) {
    console.error('❌ Erreur lors du démarrage:', error);
    process.exit(1);
  }
}

main();
