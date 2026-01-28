// Configuration PM2 pour StalkFun Bot
// Lancer avec: pm2 start ecosystem.config.cjs

module.exports = {
  apps: [{
    name: 'stalkfun-bot',
    script: 'src/index.js',
    cwd: __dirname,

    // Redémarrage automatique
    autorestart: true,
    watch: false,
    max_memory_restart: '500M',

    // Redémarrer si crash
    restart_delay: 3000,
    max_restarts: 10,
    min_uptime: '10s',

    // Logs
    error_file: './logs/error.log',
    out_file: './logs/output.log',
    log_date_format: 'YYYY-MM-DD HH:mm:ss',
    merge_logs: true,

    // Environnement
    env: {
      NODE_ENV: 'production',
    },

    // Santé - redémarrer si pas de réponse
    exp_backoff_restart_delay: 100,
  }]
};
