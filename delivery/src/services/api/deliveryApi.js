// =========================================================================
// WYNKIE — Dedicated Delivery Partner API Client
// Connects to /api/v1/delivery endpoints with robust offline/demo fallbacks
// Enforces vendor readiness gating, digital POD UPI QR, and OTP verification
// =========================================================================

export const DEMO_RIDERS = [
  {
    id: 'usr_demo_rider_1',
    fullName: 'Ravi Kumar',
    phoneNumber: '+91 98765 00006',
    email: 'ravi.rider@wynkie.in',
    role: 'DELIVERY_AGENT',
    vehicle: 'Honda Activa 6G (DL-3S-AB-1234)',
    serviceArea: 'Sector 62 & 63 Hyperlocal Hub',
    rating: 4.92,
    todayTrips: 8,
    todayEarnings: 950.0,
    activeStatus: 'ACTIVE_APPROVED',
  },
  {
    id: 'usr_demo_rider_2',
    fullName: 'Mohd. Salim',
    phoneNumber: '+91 98765 00007',
    email: 'salim.rider@wynkie.in',
    role: 'DELIVERY_AGENT',
    vehicle: 'Hero Splendor Plus (UP-16-CD-5678)',
    serviceArea: 'Indirapuram & Vaishali Sector 4',
    rating: 4.88,
    todayTrips: 6,
    todayEarnings: 720.0,
    activeStatus: 'ACTIVE_APPROVED',
  },
];

export const INITIAL_DELIVERY_TASKS = [
  {
    id: 'dt-001',
    taskNumber: 'TASK-DEL-8921',
    vendorOrderNumber: 'VO-2026-8921',
    customerOrderNumber: 'ORD-98214',
    taskStatus: 'ASSIGNED',
    deliveryType: 'EXPRESS',
    payoutAmount: 120.0,
    distanceKm: 2.4,
    estimatedMinutes: 12,
    paymentMethod: 'DIGITAL_POD',
    paymentStatus: 'UNPAID',
    orderTotal: 1499.0,
    currency: 'INR',
    vendor: {
      id: 'vnd_demo_sharma',
      name: 'Sharma Electronics & Mobile Hub',
      branch: 'Indirapuram Branch, Shop 14 Main Market',
      phone: '+91 98112 33441',
      latitude: 28.6369,
      longitude: 77.3685,
    },
    customer: {
      name: 'Pooja Varma',
      phone: null,
      maskedPhone: '******4567',
      address: 'Flat 402, Shipra Sun City, Indirapuram, Ghaziabad',
      instructions: 'Gate code 4021. Leave at door if OTP verified.',
      latitude: 28.6415,
      longitude: 77.3752,
    },
    items: [
      { name: 'Boat Rockerz 450 Bluetooth Headphone', quantity: 1, price: 1499.0 },
    ],
    isReadyForPickup: true,
    pickupInstructions: 'Pickup at Front Counter #2. Mention Order VO-2026-8921.',
    otpAttempts: 0,
    createdAt: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
  },
  {
    id: 'dt-002',
    taskNumber: 'TASK-DEL-9042',
    vendorOrderNumber: 'VO-2026-9042',
    customerOrderNumber: 'ORD-99105',
    taskStatus: 'OUT_FOR_DELIVERY',
    deliveryType: 'STANDARD',
    payoutAmount: 85.0,
    distanceKm: 1.8,
    estimatedMinutes: 8,
    paymentMethod: 'PREPAID',
    paymentStatus: 'PAID',
    orderTotal: 480.0,
    currency: 'INR',
    vendor: {
      id: 'vnd_demo_theobroma',
      name: 'Theobroma Artisanal Bakery',
      branch: 'Sector 62 High Street, Ground Floor G-18',
      phone: '+91 98115 66772',
      latitude: 28.628,
      longitude: 77.3649,
    },
    customer: {
      name: 'Rahul Mehta',
      phone: null,
      maskedPhone: '******8765',
      address: 'Tower 4, Apt 1102, Stellar Park, Sector 62, Noida',
      instructions: 'Ring doorbell twice. Fragile bakery box.',
      latitude: 28.632,
      longitude: 77.3698,
    },
    items: [
      { name: 'Overload Brownie Box (Pack of 4)', quantity: 1, price: 480.0 },
    ],
    isReadyForPickup: true,
    pickupInstructions: 'Dispatch counter at side alley. Order packed in thermal cooler.',
    otpAttempts: 0,
    createdAt: new Date(Date.now() - 40 * 60 * 1000).toISOString(),
  },
  {
    id: 'dt-003',
    taskNumber: 'TASK-DEL-7731',
    vendorOrderNumber: 'VO-2026-7731',
    customerOrderNumber: 'ORD-97450',
    taskStatus: 'ASSIGNED',
    deliveryType: 'STANDARD',
    payoutAmount: 110.0,
    distanceKm: 3.2,
    estimatedMinutes: 18,
    paymentMethod: 'PREPAID',
    paymentStatus: 'PAID',
    orderTotal: 2200.0,
    currency: 'INR',
    vendor: {
      id: 'vnd_demo_fixit',
      name: 'FixIt Mobile Clinic',
      branch: 'Sector 63 Tech Booth #4, Electronic Zone',
      phone: '+91 98119 88990',
      latitude: 28.625,
      longitude: 77.378,
    },
    customer: {
      name: 'Anjali Saxena',
      phone: null,
      maskedPhone: '******2340',
      address: 'B-74, Logix Technova, Sector 137, Noida',
      instructions: 'Reception desk drop. Hand over to security supervisor.',
      latitude: 28.514,
      longitude: 77.408,
    },
    items: [
      { name: 'Original Screen Replacement Panel (Galaxy A54)', quantity: 1, price: 2200.0 },
    ],
    isReadyForPickup: false, // Invariant: Vendor has NOT marked READY_FOR_PICKUP!
    pickupInstructions: 'Awaiting vendor packaging completion. Package is not ready for pickup.',
    otpAttempts: 0,
    createdAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
  },
  {
    id: 'dt-004',
    taskNumber: 'TASK-DEL-6520',
    vendorOrderNumber: 'VO-2026-6520',
    customerOrderNumber: 'ORD-95110',
    taskStatus: 'DELIVERED',
    deliveryType: 'EXPRESS',
    payoutAmount: 130.0,
    distanceKm: 2.1,
    estimatedMinutes: 0,
    paymentMethod: 'PREPAID',
    paymentStatus: 'PAID',
    orderTotal: 890.0,
    currency: 'INR',
    vendor: {
      id: 'vnd_demo_theobroma',
      name: 'Theobroma Artisanal Bakery',
      branch: 'Sector 62 High Street',
      phone: '+91 98115 66772',
      latitude: 28.628,
      longitude: 77.3649,
    },
    customer: {
      name: 'Kabir Verma',
      phone: null,
      maskedPhone: null,
      address: 'Noida',
      instructions: 'Handed over directly.',
      latitude: 28.63,
      longitude: 77.367,
    },
    items: [{ name: 'Dutch Truffle Cake (500g)', quantity: 1, price: 890.0 }],
    isReadyForPickup: true,
    pickupInstructions: 'Completed',
    otpAttempts: 0,
    completedAt: new Date(Date.now() - 120 * 60 * 1000).toISOString(),
    createdAt: new Date(Date.now() - 150 * 60 * 1000).toISOString(),
  },
];

let inMemoryDeliveryToken = null;
let refreshInFlight = null;
let lastRefreshedUser = null;

// Retry schedule for restoring a session while the backend is waking up or briefly unreachable
const RESTORE_RETRY_DELAYS_MS = [1200, 3000, 6000];

export function setDeliveryAccessToken(token) {
  inMemoryDeliveryToken = token || null;
}

export function getDeliveryAccessToken() {
  return inMemoryDeliveryToken;
}

export function clearDeliveryAccessToken() {
  inMemoryDeliveryToken = null;
}

export function isDeliveryDemoMode() {
  return Boolean(!import.meta.env.PROD && import.meta.env.VITE_DELIVERY_DEMO_MODE === 'true');
}

export async function refreshDeliveryToken() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const res = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      // Refresh tokens are single-use: let the browser finish rotation and store the cookie even if the tab closes
      keepalive: true,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({}),
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        clearDeliveryAccessToken();
        return null;
      }
      const err = new Error('WYNKIE server is waking up or temporarily unavailable. Please retry.');
      err.status = res.status;
      throw err;
    }
    const json = await res.json().catch(() => ({}));
    const token = json?.data?.token || json?.token || null;
    lastRefreshedUser = json?.data?.user?.id ? json.data.user : null;
    if (token) setDeliveryAccessToken(token);
    return token;
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

/**
 * Bootstrap Delivery Partner session on startup using HttpOnly refresh cookie.
 * Fails closed unless explicit non-production demo mode is enabled.
 */
export async function bootstrapDeliverySession() {
  if (isDeliveryDemoMode()) {
    return {
      authenticated: true,
      demo: true,
      rider: DEMO_RIDERS[0],
      token: null,
    };
  }

  // Only a definitive rejection signs the rider out; an unreachable server is retried, then reported
  let token = null;
  for (let attempt = 0; ; attempt += 1) {
    try {
      token = await refreshDeliveryToken();
      break;
    } catch (err) {
      if (attempt >= RESTORE_RETRY_DELAYS_MS.length) throw err;
      await new Promise((resolve) => setTimeout(resolve, RESTORE_RETRY_DELAYS_MS[attempt]));
    }
  }
  if (!token) {
    clearDeliveryAccessToken();
    return {
      authenticated: false,
      demo: false,
      rider: null,
      token: null,
    };
  }

  if (lastRefreshedUser) {
    return { authenticated: true, demo: false, rider: lastRefreshedUser, token };
  }

  try {
    const meRes = await fetch('/api/v1/auth/me', {
      method: 'GET',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
    if (!meRes.ok) {
      if (meRes.status === 401 || meRes.status === 403) {
        clearDeliveryAccessToken();
        return { authenticated: false, demo: false, rider: null, token: null };
      }
      return { authenticated: true, demo: false, rider: null, token };
    }
    const meJson = await meRes.json().catch(() => ({}));
    const user = meJson?.data?.user || meJson?.user || meJson?.data || null;
    return { authenticated: true, demo: false, rider: user, token };
  } catch {
    return { authenticated: true, demo: false, rider: null, token };
  }
}

async function deliveryFetch(url, options = {}) {
  const headers = {
    Accept: 'application/json',
    ...(options.headers || {}),
  };
  if (inMemoryDeliveryToken) {
    headers.Authorization = `Bearer ${inMemoryDeliveryToken}`;
  }

  let res;
  try {
    res = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
    });

    if (res.status === 401) {
      const newToken = await refreshDeliveryToken().catch(() => null);
      if (newToken) {
        headers.Authorization = `Bearer ${newToken}`;
        res = await fetch(url, { ...options, headers, credentials: 'include' });
      }
    }
  } catch (networkErr) {
    const err = new Error(
      'Unable to reach the WYNKIE server. Please wait a moment and try again.'
    );
    err.status = 0;
    err.code = 'NETWORK_ERROR';
    err.cause = networkErr;
    throw err;
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(json?.message || json?.error?.message || `Delivery API failed (${res.status})`);
    err.status = res.status;
    err.code = json?.code || json?.error?.code || 'DELIVERY_API_ERROR';
    throw err;
  }
  return json;
}

function isUsableLocation(location) {
  return Number.isFinite(location?.latitude) && Number.isFinite(location?.longitude);
}

function locationFields(location) {
  if (!isUsableLocation(location)) return {};
  return {
    latitude: location.latitude,
    longitude: location.longitude,
    ...(Number.isFinite(location.accuracyMeters) ? { accuracyMeters: Math.min(5000, location.accuracyMeters) } : {}),
  };
}

export const deliveryApi = {
  /**
   * End the session on the server too. Clearing only the in-memory token would sign the rider back in on reload.
   */
  async logout() {
    if (isDeliveryDemoMode()) return;
    try {
      await deliveryFetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
    } finally {
      clearDeliveryAccessToken();
    }
  },

  /**
   * Fetch assigned tasks for current rider
   */
  async getTasks(status = null) {
    if (isDeliveryDemoMode()) {
      return INITIAL_DELIVERY_TASKS.map((t) => ({ ...t, isDemoData: true }));
    }
    const url = status ? `/api/v1/delivery/tasks?status=${encodeURIComponent(status)}` : '/api/v1/delivery/tasks';
    const json = await deliveryFetch(url);
    return Array.isArray(json?.data) ? json.data : json?.data?.tasks || [];
  },

  /**
   * Fetch single task details
   */
  async getTask(taskId) {
    if (isDeliveryDemoMode()) {
      const found = INITIAL_DELIVERY_TASKS.find((t) => t.id === taskId);
      return found ? { ...found, isDemoData: true } : null;
    }
    const json = await deliveryFetch(`/api/v1/delivery/tasks/${taskId}`);
    return json?.data || null;
  },

  /**
   * Update task status (ACCEPTED, AT_PICKUP, PICKED_UP, OUT_FOR_DELIVERY, FAILED, EXCEPTION, etc.)
   * Direct DELIVERED / HANDOVER_VERIFIED_PAYMENT_PENDING transitions must use verifyOtp / verifyPodPayment / completeDelivery.
   */
  async updateStatus(taskId, status, metadata = {}) {
    if (['DELIVERED', 'HANDOVER_VERIFIED_PAYMENT_PENDING', 'PAYMENT_CONFIRMED', 'OTP_VERIFIED'].includes(status)) {
      throw new Error(`Direct ${status} status updates are prohibited; use server verification endpoints.`);
    }
    if (isDeliveryDemoMode()) {
      return { success: true, isDemoData: true, status };
    }
    const json = await deliveryFetch(`/api/v1/delivery/tasks/${taskId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status,
        ...locationFields(metadata.location),
        description: metadata.description || `Status updated to ${status}`,
        ...(metadata.failureReason ? { failureReason: metadata.failureReason } : {}),
        ...(metadata.notes ? { exceptionDetails: { notes: metadata.notes } } : {}),
      }),
    });
    return { success: true, data: json?.data };
  },

  /**
   * Verify customer OTP at doorstep (strictly server-verified; zero client-side fallback)
   */
  async verifyOtp(taskId, otp) {
    const json = await deliveryFetch(`/api/v1/delivery/tasks/${taskId}/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ otp }),
    });
    return json?.data;
  },

  /**
   * Verify dynamic Digital POD UPI QR settlement from backend gateway check
   */
  async verifyPodPayment(taskId, qrCodeId = null) {
    const json = await deliveryFetch(`/api/v1/delivery/tasks/${taskId}/pod-verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(qrCodeId ? { qrCodeId } : {}),
    });
    return json?.data;
  },

  /**
   * Finalize verified delivery via dedicated completion endpoint
   */
  async completeDelivery(taskId) {
    const json = await deliveryFetch(`/api/v1/delivery/tasks/${taskId}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    return json?.data;
  },

  /**
   * Generate Cashfree dynamic UPI QR for Digital POD
   */
  async generatePodQr(taskId, forceRefresh = false) {
    if (isDeliveryDemoMode()) {
      const randomHex = Math.random().toString(36).substring(2, 10);
      return {
        qrCodeId: `cf_qr_${randomHex}`,
        gatewayProvider: 'CASHFREE',
        qrPayload: `upi://pay?pa=wynkie.pod@icici&pn=WYNKIE+Hyperlocal&am=1499.00&cu=INR&tr=cf_pod_${randomHex}&tn=Delivery+POD+Payment`,
        amount: 1499.0,
        currency: 'INR',
        status: 'AWAITING_CUSTOMER_UPI_SCAN',
        expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        cashPaymentAllowed: false,
        isSingleUse: true,
        isDemoData: true,
      };
    }
    const json = await deliveryFetch(`/api/v1/delivery/tasks/${taskId}/pod-qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ forceRefresh }),
    });
    return json?.data;
  },

  /**
   * Update rider availability. Without a real GPS fix the location is left out, never guessed.
   */
  async updateAvailability(isOnline, location = null) {
    if (isDeliveryDemoMode()) {
      return { isOnline, updatedAt: new Date().toISOString(), isDemoData: true };
    }
    const json = await deliveryFetch('/api/v1/delivery/rider/availability', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        isOnline,
        ...(isUsableLocation(location) ? { latitude: location.latitude, longitude: location.longitude } : {}),
      }),
    });
    return json?.data;
  },

  /**
   * Get rider availability
   */
  async getAvailability() {
    if (isDeliveryDemoMode()) {
      return { isOnline: true, updatedAt: new Date().toISOString(), isDemoData: true };
    }
    const json = await deliveryFetch('/api/v1/delivery/rider/availability');
    return json?.data;
  },

  // --- Phase 2: Partner Onboarding, KYC & Training APIs ---
  async getOnboardingState() {
    const json = await deliveryFetch('/api/v1/partner-applications/delivery/me');
    return json?.data;
  },

  async saveOnboardingDraft(payload) {
    const json = await deliveryFetch('/api/v1/partner-applications/delivery/draft', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return json?.data;
  },

  async attachOnboardingDocument({ documentType, mediaAssetId, expiresAt = null }) {
    const json = await deliveryFetch('/api/v1/partner-applications/delivery/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ documentType, mediaAssetId, ...(expiresAt ? { expiresAt } : {}) }),
    });
    return json?.data;
  },

  async uploadPrivateKycDocument({ file, documentType }) {
    const mimeType = file.type || 'image/jpeg';
    const filename = file.name || `${documentType || 'kyc-document'}.jpg`;
    let contentSha256 = '';
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof file.arrayBuffer === 'function') {
      const buffer = await file.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      contentSha256 = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } else {
      contentSha256 = `${Date.now()}-${filename}-${file.size}`;
    }

    const intentRes = await deliveryFetch('/api/v1/media/upload-intent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename,
        mimeType,
        fileSizeBytes: file.size,
        contentSha256,
        isPrivate: true,
      }),
    });
    const intent = intentRes?.data || intentRes;
    const asset = intent?.mediaAsset || intent;
    const assetId = asset?.id || intent?.assetId;

    if (intent?.isDeduplicated && assetId) {
      return { ...asset, id: assetId, assetId };
    }

    const params = intent?.uploadParams;
    if (params?.uploadUrl && params?.signature && params?.apiKey && !String(params.uploadUrl).includes('mock')) {
      try {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('api_key', params.apiKey);
        formData.append('timestamp', String(params.timestamp));
        formData.append('signature', params.signature);
        if (params.folder) formData.append('folder', params.folder);
        if (params.signedPublicId) formData.append('public_id', params.signedPublicId);
        if (params.tags) formData.append('tags', params.tags);

        const uploadRes = await fetch(params.uploadUrl, {
          method: 'POST',
          body: formData,
        });
        if (uploadRes.ok) {
          const cloudJson = await uploadRes.json().catch(() => ({}));
          const confirmRes = await deliveryFetch(`/api/v1/media/${encodeURIComponent(assetId)}/confirm`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              cloudinaryPublicId: cloudJson?.public_id || null,
              width: cloudJson?.width || null,
              height: cloudJson?.height || null,
            }),
          });
          const confirmed = confirmRes?.data || confirmRes;
          const finalId = confirmed?.id || assetId;
          return { ...confirmed, id: finalId, assetId: finalId };
        }
      } catch {
        // Fall back to direct backend upload below
      }
    }

    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read selected file'));
      reader.readAsDataURL(file);
    });

    const directRes = await deliveryFetch('/api/v1/media/direct-upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename,
        mimeType,
        dataUrl,
        isPrivate: true,
      }),
    });
    const directAsset = directRes?.data || directRes;
    const directId = directAsset?.id || directAsset?.assetId;
    return { ...directAsset, id: directId, assetId: directId };
  },

  async completeTraining(answers) {
    const json = await deliveryFetch('/api/v1/partner-applications/delivery/training/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers }),
    });
    return json?.data;
  },

  async submitOnboarding(acceptAgreement = false) {
    const json = await deliveryFetch('/api/v1/partner-applications/delivery/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acceptAgreement }),
    });
    return json?.data;
  },

  async getActiveBatch() {
    if (isDeliveryDemoMode() || !inMemoryDeliveryToken) return null;
    const json = await deliveryFetch('/api/v1/delivery/partner/batches/active');
    return json?.data?.batch || null;
  },

  async sendLocationPing({ latitude, longitude, accuracyMeters = null, heading = null, speedKmh = null, capturedAt = null }) {
    if (isDeliveryDemoMode() || !inMemoryDeliveryToken) return null;
    const json = await deliveryFetch('/api/v1/delivery/rider/location', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        latitude,
        longitude,
        ...(accuracyMeters != null ? { accuracyMeters: Math.min(5000, accuracyMeters) } : {}),
        ...(heading != null ? { heading } : {}),
        ...(speedKmh != null ? { speedKmh } : {}),
        ...(capturedAt ? { capturedAt } : {}),
      }),
    });
    return json?.data || null;
  },

  async getTaskRoute(taskId) {
    if (isDeliveryDemoMode() || !inMemoryDeliveryToken || !taskId) return null;
    const json = await deliveryFetch(`/api/v1/delivery/tasks/${encodeURIComponent(taskId)}/route`);
    return json?.data || null;
  },

  async getPartnerEarnings() {
    if (isDeliveryDemoMode() || !inMemoryDeliveryToken) return null;
    const json = await deliveryFetch('/api/v1/delivery/partner/earnings');
    return json?.data || null;
  },

  async requestPartnerPayout({ amount, idempotencyKey }) {
    const json = await deliveryFetch('/api/v1/delivery/partner/payouts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount, idempotencyKey }),
    });
    return json?.data || null;
  },

  async triggerSos({ deliveryTaskId, batchId, incidentType = 'SOS', latitude, longitude, description, idempotencyKey }) {
    const json = await deliveryFetch('/api/v1/delivery/safety/sos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deliveryTaskId,
        batchId,
        incidentType,
        latitude,
        longitude,
        description,
        idempotencyKey,
      }),
    });
    return json?.data || null;
  },

  async createSupportTicket({ deliveryTaskId, category, priority = 'NORMAL', subject, description }) {
    const json = await deliveryFetch('/api/v1/delivery/support/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deliveryTaskId, category, priority, subject, description }),
    });
    return json?.data || null;
  },

  async submitRating({ deliveryTaskId, ratingDirection, score, feedback }) {
    const json = await deliveryFetch('/api/v1/delivery/ratings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deliveryTaskId, ratingDirection, score, feedback }),
    });
    return json?.data || null;
  },

  async loginWithPassword({ email, password }) {
    const res = await fetch('/api/v1/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email, password, portal: 'DELIVERY', deviceType: 'WEB' }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(json?.message || json?.error?.message || 'Sign in failed');
      err.status = res.status;
      throw err;
    }
    const data = json?.data || json;
    if (data?.token) setDeliveryAccessToken(data.token);
    return data;
  },

  async signupWithPassword({ fullName, phoneNumber, email, password }) {
    const res = await fetch('/api/v1/auth/signup', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        displayName: fullName,
        fullName,
        phoneNumber: phoneNumber || null,
        email,
        password,
        portal: 'DELIVERY',
        deviceType: 'WEB',
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(json?.message || json?.error?.message || 'Partner registration failed');
      err.status = res.status;
      throw err;
    }
    const data = json?.data || json;
    if (data?.token) setDeliveryAccessToken(data.token);
    return data;
  },

  async listSessions() {
    if (isDeliveryDemoMode() || !inMemoryDeliveryToken) return [];
    const json = await deliveryFetch('/api/v1/auth/sessions', {
      headers: { 'X-Wynkie-Portal': 'DELIVERY' },
    });
    return Array.isArray(json?.data?.sessions) ? json.data.sessions : [];
  },

  async revokeSession(sessionId) {
    if (isDeliveryDemoMode() || !inMemoryDeliveryToken) return null;
    return deliveryFetch(`/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
      headers: { 'X-Wynkie-Portal': 'DELIVERY' },
    });
  },

  async requestPasswordReset({ email }) {
    const res = await fetch('/api/v1/auth/password/reset-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email, portal: 'DELIVERY' }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(json?.message || json?.error?.message || 'Recovery request failed');
      err.status = res.status;
      throw err;
    }
    return json?.data || json;
  },

  async confirmPasswordReset({ email, otp = null, token = null, newPassword }) {
    const res = await fetch('/api/v1/auth/password/reset-confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email, otp, token, newPassword, portal: 'DELIVERY' }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(json?.message || json?.error?.message || 'Password reset failed');
      err.status = res.status;
      throw err;
    }
    return json?.data || json;
  },

  async getNotifications() {
    if (isDeliveryDemoMode() || !inMemoryDeliveryToken) return [];
    const json = await deliveryFetch('/api/v1/notifications?limit=20');
    const items = json?.data?.notifications || json?.data?.items || json?.data || [];
    return Array.isArray(items) ? items : [];
  },

  async markNotificationsRead() {
    if (isDeliveryDemoMode() || !inMemoryDeliveryToken) return null;
    return deliveryFetch('/api/v1/notifications/read-all', { method: 'POST' });
  },
};

