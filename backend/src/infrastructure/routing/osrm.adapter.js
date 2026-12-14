// =========================================================================
// WYNKIE Smart Delivery — OSRM Road-Network Routing Adapter
// Uses self-hosted OSRM HTTP Table & Route APIs (lon,lat order).
// NEVER silently falls back to straight-line distance when unavailable.
// =========================================================================

const {
  RoutingProvider,
  RoutingProviderUnavailableError,
  assertValidCoordinates,
} = require('./routing-provider.interface');

class OsrmRoutingAdapter extends RoutingProvider {
  constructor({
    baseUrl = '',
    profile = 'driving',
    timeoutMs = 5000,
    maxRetries = 1,
    fetchImpl = globalThis.fetch,
  } = {}) {
    super('osrm');
    this.baseUrl = String(baseUrl || '').trim().replace(/\/+$/, '');
    this.profile = String(profile || 'driving').trim().toLowerCase();
    this.timeoutMs = Math.max(500, Number(timeoutMs) || 5000);
    this.maxRetries = Math.min(3, Math.max(0, Number(maxRetries) || 0));
    this.fetchImpl = fetchImpl;
  }

  _requireConfiguredBaseUrl() {
    if (!this.baseUrl) {
      throw new RoutingProviderUnavailableError(
        'OSRM_BASE_URL is not configured. Configure a self-hosted OSRM server to enable road-network routing.',
        this.name
      );
    }
    if (!/^https?:\/\//i.test(this.baseUrl)) {
      throw new RoutingProviderUnavailableError(
        'OSRM_BASE_URL must be a valid HTTP or HTTPS URL.',
        this.name
      );
    }
    if (process.env.NODE_ENV === 'production' && /project-osrm\.org/i.test(this.baseUrl)) {
      throw new RoutingProviderUnavailableError(
        'Public OSRM demo server (project-osrm.org) is prohibited in production. Configure a self-hosted OSRM_BASE_URL.',
        this.name
      );
    }
  }

  /**
   * OSRM expects coordinates strictly as `longitude,latitude` separated by `;`.
   */
  _formatCoordinates(points) {
    return points.map((p) => `${p.longitude},${p.latitude}`).join(';');
  }

  async _requestJson(path) {
    this._requireConfiguredBaseUrl();
    if (typeof this.fetchImpl !== 'function') {
      throw new RoutingProviderUnavailableError('HTTP fetch implementation unavailable for OSRM adapter', this.name);
    }

    const url = `${this.baseUrl}${path}`;
    let lastError = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await this.fetchImpl(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new RoutingProviderUnavailableError(
            `OSRM returned HTTP ${res.status}`,
            this.name,
            { status: res.status }
          );
        }
        const data = await res.json();
        if (!data || data.code !== 'Ok') {
          throw new RoutingProviderUnavailableError(
            `OSRM error response: ${data?.code || 'UNKNOWN'}`,
            this.name,
            { code: data?.code, message: data?.message }
          );
        }
        return data;
      } catch (err) {
        lastError = err;
        if (err instanceof RoutingProviderUnavailableError && err.details?.status && err.details.status < 500) {
          throw err;
        }
      } finally {
        clearTimeout(timer);
      }
    }

    throw new RoutingProviderUnavailableError(
      lastError?.name === 'AbortError'
        ? `OSRM routing request timed out after ${this.timeoutMs}ms`
        : `OSRM routing provider unavailable: ${lastError?.message || 'network failure'}`,
      this.name
    );
  }

  async getMatrix(points) {
    const valid = assertValidCoordinates(points, 'routing matrix points');
    const coords = this._formatCoordinates(valid);
    const data = await this._requestJson(
      `/table/v1/${encodeURIComponent(this.profile)}/${coords}?annotations=duration,distance`
    );

    const n = valid.length;
    if (
      !Array.isArray(data.durations) ||
      data.durations.length !== n ||
      !Array.isArray(data.distances) ||
      data.distances.length !== n
    ) {
      throw new RoutingProviderUnavailableError('OSRM matrix response dimensions do not match input coordinates', this.name);
    }

    const durationsSeconds = data.durations.map((row, i) => {
      if (!Array.isArray(row) || row.length !== n) {
        throw new RoutingProviderUnavailableError(`OSRM durations row ${i} malformed`, this.name);
      }
      return row.map((v) => {
        const num = Number(v);
        if (!Number.isFinite(num) || num < 0) {
          throw new RoutingProviderUnavailableError(`OSRM returned invalid duration at row ${i}`, this.name);
        }
        return Math.round(num);
      });
    });

    const distancesMeters = data.distances.map((row, i) => {
      if (!Array.isArray(row) || row.length !== n) {
        throw new RoutingProviderUnavailableError(`OSRM distances row ${i} malformed`, this.name);
      }
      return row.map((v) => {
        const num = Number(v);
        if (!Number.isFinite(num) || num < 0) {
          throw new RoutingProviderUnavailableError(`OSRM returned invalid distance at row ${i}`, this.name);
        }
        return Math.round(num);
      });
    });

    return {
      provider: this.name,
      profile: this.profile,
      distancesMeters,
      durationsSeconds,
      isRoadEstimate: true,
    };
  }

  async getRoute(orderedPoints) {
    const valid = assertValidCoordinates(orderedPoints, 'route waypoints');
    if (valid.length < 2) {
      throw new RoutingProviderUnavailableError('OSRM route requires at least 2 waypoints', this.name);
    }
    const coords = this._formatCoordinates(valid);
    const data = await this._requestJson(
      `/route/v1/${encodeURIComponent(this.profile)}/${coords}?overview=full&geometries=geojson&steps=false`
    );

    const route = Array.isArray(data.routes) ? data.routes[0] : null;
    if (!route || !Number.isFinite(Number(route.distance)) || !Number.isFinite(Number(route.duration))) {
      throw new RoutingProviderUnavailableError('OSRM route response missing distance/duration', this.name);
    }

    const expectedLegs = valid.length - 1;
    const rawLegs = Array.isArray(route.legs) ? route.legs : [];
    if (rawLegs.length !== expectedLegs) {
      throw new RoutingProviderUnavailableError('OSRM route legs count does not match waypoints', this.name);
    }

    const legs = rawLegs.map((leg, idx) => {
      const dist = Number(leg?.distance);
      const dur = Number(leg?.duration);
      if (!Number.isFinite(dist) || dist < 0 || !Number.isFinite(dur) || dur < 0) {
        throw new RoutingProviderUnavailableError(`OSRM returned invalid leg metrics at index ${idx}`, this.name);
      }
      return {
        distanceMeters: Math.round(dist),
        durationSeconds: Math.round(dur),
      };
    });

    let geometry = null;
    if (
      route.geometry &&
      route.geometry.type === 'LineString' &&
      Array.isArray(route.geometry.coordinates)
    ) {
      geometry = {
        type: 'LineString',
        coordinates: route.geometry.coordinates.filter(
          (pair) =>
            Array.isArray(pair) &&
            pair.length >= 2 &&
            Number.isFinite(Number(pair[0])) &&
            Number.isFinite(Number(pair[1]))
        ),
      };
    }

    return {
      provider: this.name,
      profile: this.profile,
      distanceMeters: Math.round(Number(route.distance)),
      durationSeconds: Math.round(Number(route.duration)),
      legs,
      geometry,
      isRoadEstimate: true,
    };
  }
}

module.exports = { OsrmRoutingAdapter };
