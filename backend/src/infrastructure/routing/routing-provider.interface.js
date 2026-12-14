// =========================================================================
// WYNKIE Smart Delivery — Routing Provider Interface & Geo Helpers
// Provider-neutral contract so OSRM, Valhalla, or GraphHopper can be swapped.
// =========================================================================

const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

function isValidLatLng(lat, lng) {
  if (lat === null || lat === undefined || lat === '' || lng === null || lng === undefined || lng === '') {
    return false;
  }
  const la = Number(lat);
  const lo = Number(lng);
  return (
    Number.isFinite(la) &&
    Number.isFinite(lo) &&
    la >= -90 &&
    la <= 90 &&
    lo >= -180 &&
    lo <= 180
  );
}

function assertValidCoordinates(points, label = 'coordinates') {
  if (!Array.isArray(points) || points.length === 0) {
    throw new AppError(`Routing requires a non-empty array of ${label}`, 400, ErrorCodes.VALIDATION_ERROR);
  }
  return points.map((pt, idx) => {
    const rawLat = pt?.latitude ?? pt?.lat;
    const rawLng = pt?.longitude ?? pt?.lng ?? pt?.lon;
    if (!isValidLatLng(rawLat, rawLng)) {
      throw new AppError(`Invalid ${label} at index ${idx}`, 422, ErrorCodes.VALIDATION_ERROR);
    }
    return { latitude: Number(rawLat), longitude: Number(rawLng) };
  });
}

/**
 * Great-circle Haversine distance in kilometers.
 * STRICTLY for coarse preliminary filtering — NEVER presented as driving distance.
 */
function haversineDistanceKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371.0088;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

class RoutingProviderUnavailableError extends AppError {
  constructor(message, provider = 'unknown', details = null) {
    super(message, 503, ErrorCodes.SERVICE_UNAVAILABLE || 'SERVICE_UNAVAILABLE', details);
    this.code = 'ROUTING_PROVIDER_UNAVAILABLE';
    this.provider = provider;
  }
}

class RoutingProvider {
  constructor(name = 'unknown') {
    this.name = name;
  }

  /**
   * Compute road-network duration (seconds) & distance (meters) matrix.
   * @param {Array<{latitude:number, longitude:number}>} points
   * @returns {Promise<{provider:string, profile:string, distancesMeters:number[][], durationsSeconds:number[][], isRoadEstimate:boolean}>}
   */
  async getMatrix(/* points */) {
    throw new Error('getMatrix() must be implemented by routing provider adapter');
  }

  /**
   * Compute ordered road-network route geometry & totals.
   * @param {Array<{latitude:number, longitude:number}>} orderedPoints
   * @returns {Promise<{provider:string, profile:string, distanceMeters:number, durationSeconds:number, legs:Array<{distanceMeters:number, durationSeconds:number}>, geometry:Object|null, isRoadEstimate:boolean}>}
   */
  async getRoute(/* orderedPoints */) {
    throw new Error('getRoute() must be implemented by routing provider adapter');
  }
}

module.exports = {
  RoutingProvider,
  RoutingProviderUnavailableError,
  isValidLatLng,
  assertValidCoordinates,
  haversineDistanceKm,
};
