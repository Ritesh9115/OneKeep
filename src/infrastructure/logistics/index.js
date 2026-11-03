// =========================================================================
// WYNKIE — Logistics Infrastructure Registry & Factory (MOD-08)
// Provider-neutral factory providing carrier adapters
// =========================================================================

const ILogisticsProvider = require('./logistics-provider.interface');
const MockLogisticsAdapter = require('./mock-logistics.adapter');
const ShadowfaxAdapter = require('./shadowfax.adapter');
const DunzoAdapter = require('./dunzo.adapter');
const ShiprocketAdapter = require('./shiprocket.adapter');

// Singleton cached adapter instances
const adapterCache = new Map();

/**
 * Get or instantiate a logistics provider adapter by carrier code.
 * Falls back to MockLogisticsAdapter for local dev, sandbox, testing, or internal fleet.
 * 
 * @param {string} [carrierCode='WYNKIE_FLEET']
 * @returns {ILogisticsProvider}
 */
function getLogisticsAdapter(carrierCode = 'WYNKIE_FLEET') {
  const normalized = (carrierCode || 'WYNKIE_FLEET').toUpperCase();

  if (adapterCache.has(normalized)) {
    return adapterCache.get(normalized);
  }

  let adapter;
  switch (normalized) {
    case 'SHADOWFAX':
      adapter = new ShadowfaxAdapter();
      break;
    case 'DUNZO':
      adapter = new DunzoAdapter();
      break;
    case 'SHIPROCKET':
      adapter = new ShiprocketAdapter();
      break;
    case 'MOCK_3PL':
    case 'WYNKIE_FLEET':
    default:
      adapter = new MockLogisticsAdapter({ carrierCode: normalized });
      break;
  }

  adapterCache.set(normalized, adapter);
  return adapter;
}

module.exports = {
  ILogisticsProvider,
  MockLogisticsAdapter,
  ShadowfaxAdapter,
  DunzoAdapter,
  ShiprocketAdapter,
  getLogisticsAdapter,
};

