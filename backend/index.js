// =========================================================================
// ONE KEEP — Package Root Entrypoint
// Re-exports application and server instance for process runners and testing
// =========================================================================

const { app, createApp } = require('./src/app');
const { startServer, gracefulShutdown } = require('./src/server');

if (require.main === module) {
  startServer().catch(async (err) => {
    console.error('[OneKeep] Server startup aborted:', err?.message || err);
    await gracefulShutdown('startup_failure');
  });
}

module.exports = {
  app,
  createApp,
  startServer,
  gracefulShutdown,
};

