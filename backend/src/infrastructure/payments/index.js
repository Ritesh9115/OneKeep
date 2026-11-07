// =========================================================================
// WYNKIE — Payment Infrastructure Registry (Part 6.1)
// Provider-neutral payment interface and Cashfree PG adapter factory.
// =========================================================================

const PaymentProvider = require('./payment-provider.interface');
const CashfreeAdapter = require('./cashfree.adapter');

let defaultCashfreeAdapter = null;

function getCashfreeAdapter(config = {}) {
  if (!defaultCashfreeAdapter || Object.keys(config).length > 0) {
    defaultCashfreeAdapter = new CashfreeAdapter(config);
  }
  return defaultCashfreeAdapter;
}

module.exports = {
  PaymentProvider,
  CashfreeAdapter,
  getCashfreeAdapter,
};

