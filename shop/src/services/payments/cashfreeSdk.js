// =========================================================================
// WYNKIE — Official Cashfree Web SDK v3 Loader & Checkout Helper
// Loads https://sdk.cashfree.com/js/v3/cashfree.js idempotently on demand.
// =========================================================================

const CASHFREE_SDK_URL = 'https://sdk.cashfree.com/js/v3/cashfree.js';

let sdkPromise = null;

/**
 * Lazy-load Cashfree Web JS SDK v3 and return window.Cashfree constructor.
 * @returns {Promise<Function>}
 */
export function loadCashfreeSdk() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Cashfree SDK requires a browser environment'));
  }

  if (typeof window.Cashfree === 'function') {
    return Promise.resolve(window.Cashfree);
  }

  if (sdkPromise) {
    return sdkPromise;
  }

  sdkPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${CASHFREE_SDK_URL}"]`);
    if (existing) {
      const checkReady = () => {
        if (typeof window.Cashfree === 'function') {
          resolve(window.Cashfree);
        } else {
          sdkPromise = null;
          reject(new Error('Cashfree SDK loaded but window.Cashfree is unavailable'));
        }
      };
      existing.addEventListener('load', checkReady, { once: true });
      existing.addEventListener(
        'error',
        () => {
          sdkPromise = null;
          reject(new Error('Failed to load Cashfree payment script'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = CASHFREE_SDK_URL;
    script.async = true;
    script.onload = () => {
      if (typeof window.Cashfree === 'function') {
        resolve(window.Cashfree);
      } else {
        sdkPromise = null;
        reject(new Error('Cashfree SDK initialized without Cashfree global'));
      }
    };
    script.onerror = () => {
      sdkPromise = null;
      reject(new Error('Unable to load Cashfree payment SDK. Please check network connectivity.'));
    };
    document.head.appendChild(script);
  });

  return sdkPromise;
}

/**
 * Launch Cashfree Hosted Modal / Drop-in checkout for a backend-issued payment_session_id.
 * @param {Object} params
 * @param {string} params.paymentSessionId
 * @param {string} [params.environment='sandbox'] - 'sandbox' | 'production'
 * @param {string} [params.redirectTarget='_modal'] - '_modal' | '_self'
 */
export async function openCashfreeCheckout({
  paymentSessionId,
  environment = 'sandbox',
  redirectTarget = '_modal',
}) {
  if (!paymentSessionId) {
    throw new Error('Cashfree paymentSessionId is required');
  }

  const CashfreeConstructor = await loadCashfreeSdk();
  const mode = String(environment).toLowerCase() === 'production' ? 'production' : 'sandbox';
  const cashfree = CashfreeConstructor({ mode });

  return cashfree.checkout({
    paymentSessionId,
    redirectTarget,
  });
}
