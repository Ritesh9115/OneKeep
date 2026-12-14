// =========================================================================
// WYNKIE Smart Delivery — Routing Provider Factory
// =========================================================================

const { getSmartDispatchConfig } = require('../../modules/delivery/smartDispatchConfig');
const { OsrmRoutingAdapter } = require('./osrm.adapter');
const { RoutingProviderUnavailableError } = require('./routing-provider.interface');

function createRoutingProvider(overrides = {}) {
  const cfg = getSmartDispatchConfig();
  const providerName = String(overrides.provider || cfg.routingProvider || 'osrm').toLowerCase();

  if (providerName === 'osrm') {
    return new OsrmRoutingAdapter({
      baseUrl: overrides.baseUrl ?? cfg.osrmBaseUrl,
      profile: overrides.profile ?? cfg.osrmProfile,
      timeoutMs: overrides.timeoutMs ?? cfg.osrmTimeoutMs,
      maxRetries: overrides.maxRetries ?? cfg.osrmMaxRetries,
      fetchImpl: overrides.fetchImpl || globalThis.fetch,
    });
  }

  throw new RoutingProviderUnavailableError(
    `Unsupported DELIVERY_ROUTING_PROVIDER: "${providerName}". Supported: osrm.`,
    providerName
  );
}

module.exports = {
  createRoutingProvider,
};
