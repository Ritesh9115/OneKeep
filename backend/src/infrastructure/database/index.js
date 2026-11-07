// =========================================================================
// ONE KEEP — Database Infrastructure Module
// Exports database configuration, TLS verification, and pool managers
// =========================================================================

const databaseConfig = require('./databaseConfig');

module.exports = {
  ...databaseConfig,
};

