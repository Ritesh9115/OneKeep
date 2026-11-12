// =========================================================================
// ONE KEEP — Money & Minor-Unit (Paise) Allocation Utilities
// Guarantees zero floating-point rounding leakage on split orders/coupons
// =========================================================================

const { Prisma } = require('@prisma/client');

/**
 * Convert numeric/string/Decimal major currency amount (INR) to integer minor units (paise).
 * @param {number|string|Prisma.Decimal|null|undefined} amount
 * @returns {number}
 */
function toPaise(amount) {
  if (amount === null || amount === undefined || amount === '') return 0;
  try {
    const dec = amount instanceof Prisma.Decimal ? amount : new Prisma.Decimal(amount);
    return Math.round(Number(dec.mul(100).toFixed(0)));
  } catch {
    const n = Number(amount);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
  }
}

/**
 * Convert integer paise back to 2-decimal INR string or Prisma.Decimal.
 * @param {number} paise
 * @returns {Prisma.Decimal}
 */
function fromPaise(paise) {
  const safe = Math.round(Number(paise) || 0);
  return new Prisma.Decimal((safe / 100).toFixed(2));
}

/**
 * Format integer paise as fixed 2-decimal INR string.
 * @param {number} paise
 * @returns {string}
 */
function formatPaise(paise) {
  const safe = Math.round(Number(paise) || 0);
  return (safe / 100).toFixed(2);
}

/**
 * Equal minor-unit split across N buckets (largest remainder to earliest buckets).
 * Example: 5000 paise / 3 => [1667, 1667, 1666].
 * @param {number} totalPaise
 * @param {number} count
 * @returns {number[]}
 */
function allocateEqualPaise(totalPaise, count) {
  const n = Math.max(0, Math.floor(count));
  if (n === 0) return [];
  const total = Math.round(Number(totalPaise) || 0);
  const base = Math.trunc(total / n);
  let rem = total - base * n;
  const out = [];
  for (let i = 0; i < n; i++) {
    if (rem > 0) {
      out.push(base + 1);
      rem -= 1;
    } else if (rem < 0) {
      out.push(base - 1);
      rem += 1;
    } else {
      out.push(base);
    }
  }
  return out;
}

/**
 * Proportional minor-unit split across buckets using integer largest-remainder method.
 * Strictly guarantees sum(result) === totalPaise.
 *
 * @param {number} totalPaise
 * @param {number[]} weights - Positive weights (e.g., vendor subtotals in paise)
 * @returns {number[]}
 */
function allocateProportionalPaise(totalPaise, weights) {
  if (!Array.isArray(weights) || weights.length === 0) return [];
  const total = Math.max(0, Math.round(Number(totalPaise) || 0));
  if (total === 0) return weights.map(() => 0);

  const safeWeights = weights.map((w) => Math.max(0, Math.round(Number(w) || 0)));
  const totalWeight = safeWeights.reduce((sum, w) => sum + w, 0);
  if (totalWeight <= 0) {
    return allocateEqualPaise(total, weights.length);
  }

  const shares = safeWeights.map((w, idx) => {
    const exact = (total * w) / totalWeight;
    const floored = Math.floor(exact);
    return {
      idx,
      floored,
      fraction: exact - floored,
    };
  });

  let remaining = total - shares.reduce((sum, s) => sum + s.floored, 0);
  const byFraction = [...shares].sort((a, b) => {
    if (b.fraction !== a.fraction) return b.fraction - a.fraction;
    return a.idx - b.idx;
  });

  for (let i = 0; i < remaining; i++) {
    byFraction[i % byFraction.length].floored += 1;
  }

  const out = new Array(weights.length);
  for (const s of shares) {
    out[s.idx] = s.floored;
  }
  return out;
}

module.exports = {
  toPaise,
  fromPaise,
  formatPaise,
  allocateEqualPaise,
  allocateProportionalPaise,
};
