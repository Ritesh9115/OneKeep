// =========================================================================
// ONE KEEP — Canonical Catalog Service
// =========================================================================

class CatalogService {
  /**
   * @param {import('../../repositories/CatalogRepository')} catalogRepo
   */
  constructor(catalogRepo) {
    this.catalogRepo = catalogRepo;
  }

  async createBrand(data) {
    return this.catalogRepo.createBrand(data);
  }

  async getBrands(options = {}) {
    return this.catalogRepo.getBrands(options);
  }

  async getBrandById(id) {
    return this.catalogRepo.getBrandById(id);
  }

  async createCatalogProduct(data) {
    return this.catalogRepo.createCatalogProduct(data);
  }

  async getCatalogProducts(options = {}) {
    return this.catalogRepo.getCatalogProducts(options);
  }

  async getCatalogProductById(id) {
    return this.catalogRepo.getCatalogProductById(id);
  }

  async createCatalogVariant(productId, data) {
    return this.catalogRepo.createCatalogVariant(productId, data);
  }

  async addProductIdentifier(data) {
    return this.catalogRepo.addProductIdentifier(data);
  }

  /**
   * Lookup barcode in Wynkie Master Catalog first, then Open Food Facts as an external suggestion.
   */
  async lookupByBarcode(barcode) {
    const trimmed = String(barcode || '').trim();
    const matches = await this.catalogRepo.lookupCatalogByBarcode(trimmed);
    if (Array.isArray(matches) && matches.length > 0) {
      const first = matches[0];
      return {
        source: 'WYNKIE_MASTER_CATALOG',
        isSuggestion: false,
        requiresVendorConfirmation: false,
        barcode: trimmed,
        matches: matches.map((m) => ({
          identifierId: m.id,
          idType: m.idType,
          idValue: m.idValue,
          catalogVariant: m.catalogVariant,
          catalogProduct: m.catalogVariant?.catalogProduct || m.catalogVariant?.product || null,
        })),
        product: first.catalogVariant?.catalogProduct || first.catalogVariant?.product || null,
      };
    }

    // Open Food Facts fallback for numeric EAN/UPC/GTIN (8-14 digits)
    if (/^\d{8,14}$/.test(trimmed) && typeof fetch === 'function') {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      try {
        const res = await fetch(
          `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(trimmed)}.json`,
          {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              'User-Agent': 'WYNKIE-VendorPortal/1.0 (https://wynkie.in)',
            },
            signal: controller.signal,
          }
        );
        if (res.ok) {
          const payload = await res.json().catch(() => null);
          if (payload?.status === 1 && payload?.product) {
            const p = payload.product;
            return {
              source: 'OPEN_FOOD_FACTS',
              isSuggestion: true,
              requiresVendorConfirmation: true,
              attribution: 'Open Food Facts (ODbL)',
              barcode: trimmed,
              matches: [],
              product: {
                title: p.product_name || p.generic_name || 'Packaged Product',
                brandName: p.brands || null,
                quantityText: p.quantity || null,
                categoryHint: Array.isArray(p.categories_tags) ? p.categories_tags[0] : null,
                imageUrl: p.image_front_small_url || p.image_url || null,
                barcode: trimmed,
              },
            };
          }
        }
      } catch {
        // Resilient fallback when external lookup is unreachable or times out
      } finally {
        clearTimeout(timeout);
      }
    }

    return {
      source: 'NONE',
      isSuggestion: false,
      requiresVendorConfirmation: false,
      barcode: trimmed,
      matches: [],
      product: null,
    };
  }
}

module.exports = CatalogService;

