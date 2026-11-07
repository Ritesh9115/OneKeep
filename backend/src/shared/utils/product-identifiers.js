// =========================================================================
// ONE KEEP — Product Identifier & GS1 / ISBN Check-Digit Validation
// Validates GTIN-8, GTIN-12 (UPC-A), GTIN-13 (EAN-13), GTIN-14, ISBN-10, ISBN-13
// Distinguishes generic BARCODE from globally registered GS1 formats.
// =========================================================================

/**
 * Calculates GS1 Modulo 10 check digit.
 * Alternates weights 3, 1 right-to-left from the digit preceding the check digit.
 */
function calculateGtinCheckDigit(payloadDigits) {
  let sum = 0;
  for (let i = payloadDigits.length - 1, multiplier = 3; i >= 0; i--, multiplier = multiplier === 3 ? 1 : 3) {
    sum += parseInt(payloadDigits[i], 10) * multiplier;
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * Validates GS1 GTIN format and check digit.
 */
function validateGtin(value, allowedLengths = [8, 12, 13, 14]) {
  const clean = String(value).replace(/[\s-]/g, '');
  if (!/^\d+$/.test(clean)) {
    return { isValid: false, error: 'GTIN must contain digits only' };
  }
  if (!allowedLengths.includes(clean.length)) {
    return {
      isValid: false,
      error: `GTIN length must be one of [${allowedLengths.join(', ')}], got ${clean.length}`,
    };
  }

  const payload = clean.slice(0, -1);
  const actualCheck = parseInt(clean.slice(-1), 10);
  const expectedCheck = calculateGtinCheckDigit(payload);

  if (actualCheck !== expectedCheck) {
    return {
      isValid: false,
      error: `Invalid check digit: expected ${expectedCheck}, got ${actualCheck}`,
    };
  }

  return { isValid: true, normalized: clean };
}

/**
 * Validates ISBN-10 check digit (Modulo 11).
 */
function validateIsbn10(value) {
  const clean = String(value).replace(/[\s-]/g, '').toUpperCase();
  if (!/^\d{9}[\dX]$/.test(clean)) {
    return { isValid: false, error: 'ISBN-10 must be 10 characters (9 digits + 1 digit/X check)' };
  }

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += parseInt(clean[i], 10) * (10 - i);
  }
  const checkChar = clean[9];
  sum += checkChar === 'X' ? 10 : parseInt(checkChar, 10);

  if (sum % 11 !== 0) {
    return { isValid: false, error: 'Invalid ISBN-10 check digit' };
  }

  return { isValid: true, normalized: clean };
}

/**
 * Validates ISBN-13 (starts with 978 or 979, uses GS1 Modulo 10).
 */
function validateIsbn13(value) {
  const clean = String(value).replace(/[\s-]/g, '');
  if (!/^(978|979)\d{10}$/.test(clean)) {
    return { isValid: false, error: 'ISBN-13 must be 13 digits starting with 978 or 979' };
  }

  const gtinResult = validateGtin(clean, [13]);
  if (!gtinResult.isValid) {
    return { isValid: false, error: `Invalid ISBN-13: ${gtinResult.error}` };
  }

  return { isValid: true, normalized: clean };
}

/**
 * Validates a product identifier given its type and value.
 *
 * @param {string} idType - 'GTIN', 'GTIN-8', 'GTIN-12', 'UPC', 'GTIN-13', 'EAN', 'GTIN-14', 'ISBN', 'ISBN-10', 'ISBN-13', 'BARCODE'
 * @param {string} idValue - The identifier string to validate
 * @returns {{
 *   isValid: boolean,
 *   idType: string,
 *   idValue: string,
 *   isGs1Global: boolean,
 *   error?: string
 * }}
 */
function validateProductIdentifier(idType, idValue) {
  if (!idType || !idValue) {
    return { isValid: false, idType, idValue, isGs1Global: false, error: 'idType and idValue are required' };
  }

  const rawType = idType.toUpperCase().trim();
  const rawValue = String(idValue).trim();

  switch (rawType) {
    case 'GTIN': {
      const res = validateGtin(rawValue, [8, 12, 13, 14]);
      return {
        isValid: res.isValid,
        idType: 'GTIN',
        idValue: res.normalized || rawValue,
        isGs1Global: true,
        error: res.error,
      };
    }

    case 'GTIN-8': {
      const res = validateGtin(rawValue, [8]);
      return {
        isValid: res.isValid,
        idType: 'GTIN-8',
        idValue: res.normalized || rawValue,
        isGs1Global: true,
        error: res.error,
      };
    }

    case 'UPC':
    case 'GTIN-12':
    case 'UPC-A': {
      const res = validateGtin(rawValue, [12]);
      return {
        isValid: res.isValid,
        idType: 'UPC',
        idValue: res.normalized || rawValue,
        isGs1Global: true,
        error: res.error,
      };
    }

    case 'EAN':
    case 'GTIN-13':
    case 'EAN-13': {
      const res = validateGtin(rawValue, [13]);
      return {
        isValid: res.isValid,
        idType: 'EAN',
        idValue: res.normalized || rawValue,
        isGs1Global: true,
        error: res.error,
      };
    }

    case 'GTIN-14':
    case 'ITF-14': {
      const res = validateGtin(rawValue, [14]);
      return {
        isValid: res.isValid,
        idType: 'GTIN-14',
        idValue: res.normalized || rawValue,
        isGs1Global: true,
        error: res.error,
      };
    }

    case 'ISBN': {
      const clean = rawValue.replace(/[\s-]/g, '');
      if (clean.length === 10) {
        const res = validateIsbn10(clean);
        return {
          isValid: res.isValid,
          idType: 'ISBN-10',
          idValue: res.normalized || rawValue,
          isGs1Global: false, // ISBN-10 is pre-GS1 integration
          error: res.error,
        };
      } else if (clean.length === 13) {
        const res = validateIsbn13(clean);
        return {
          isValid: res.isValid,
          idType: 'ISBN-13',
          idValue: res.normalized || rawValue,
          isGs1Global: true,
          error: res.error,
        };
      }
      return {
        isValid: false,
        idType: 'ISBN',
        idValue: rawValue,
        isGs1Global: false,
        error: 'ISBN must be 10 or 13 characters in length',
      };
    }

    case 'ISBN-10': {
      const res = validateIsbn10(rawValue);
      return {
        isValid: res.isValid,
        idType: 'ISBN-10',
        idValue: res.normalized || rawValue,
        isGs1Global: false,
        error: res.error,
      };
    }

    case 'ISBN-13': {
      const res = validateIsbn13(rawValue);
      return {
        isValid: res.isValid,
        idType: 'ISBN-13',
        idValue: res.normalized || rawValue,
        isGs1Global: true,
        error: res.error,
      };
    }

    case 'BARCODE': {
      // Generic internal/store barcode (Code 128, Code 39, QR, custom)
      // Allowed for vendor inventory, but explicitly NOT marked as globally registered GS1
      if (rawValue.length < 1 || rawValue.length > 100) {
        return {
          isValid: false,
          idType: 'BARCODE',
          idValue: rawValue,
          isGs1Global: false,
          error: 'BARCODE length must be between 1 and 100 characters',
        };
      }
      return {
        isValid: true,
        idType: 'BARCODE',
        idValue: rawValue,
        isGs1Global: false, // Explicit distinction
      };
    }

    default:
      return {
        isValid: false,
        idType: rawType,
        idValue: rawValue,
        isGs1Global: false,
        error: `Invalid idType: ${idType}. Supported types: GTIN, GTIN-8, UPC (GTIN-12), EAN (GTIN-13), GTIN-14, ISBN-10, ISBN-13, BARCODE`,
      };
  }
}

module.exports = {
  calculateGtinCheckDigit,
  validateGtin,
  validateIsbn10,
  validateIsbn13,
  validateProductIdentifier,
};
