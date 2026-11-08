// =========================================================================
// WYNKIE — PM2 Production Process Manager Configuration
// Manages Monolith API cluster, Outbox worker, and Reservation Reaper
// =========================================================================

module.exports = {
  apps: [
    {
      name: 'wynkie-api',
      script: 'backend/src/server.js',
      cwd: __dirname,
      instances: 2,
      exec_mode: 'cluster',
      autorestart: true,
      watch: false,
      max_memory_restart: '1G',
      kill_timeout: 5000,
      env: {
        NODE_ENV: 'production',
        PORT: 4000,
        APP_ROLE: 'api',
      },
    },
    {
      name: 'wynkie-outbox-worker',
      script: 'backend/src/workers/outboxWorker.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '500M',
      env: {
        NODE_ENV: 'production',
        APP_ROLE: 'worker',
      },
    },
    {
      name: 'wynkie-reaper-worker',
      script: 'backend/src/workers/reservationReaper.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '500M',
      env: {
        NODE_ENV: 'production',
        APP_ROLE: 'worker',
      },
    },
  ],
};

