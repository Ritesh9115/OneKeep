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
}

module.exports = CatalogService;

