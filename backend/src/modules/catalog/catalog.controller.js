// =========================================================================
// ONE KEEP — Canonical Catalog Controller
// =========================================================================

class CatalogController {
  /**
   * @param {import('./catalog.service')} catalogService
   */
  constructor(catalogService) {
    this.catalogService = catalogService;
  }

  async getBrands(req, res, next) {
    try {
      const { search, limit, offset } = req.query;
      const result = await this.catalogService.getBrands({ search, limit, offset });
      return res.status(200).json({
        status: 'success',
        data: result.brands,
        meta: { total: result.total },
      });
    } catch (err) {
      next(err);
    }
  }

  async getBrandById(req, res, next) {
    try {
      const { brandId } = req.params;
      const brand = await this.catalogService.getBrandById(brandId);
      return res.status(200).json({
        status: 'success',
        data: brand,
      });
    } catch (err) {
      next(err);
    }
  }

  async createBrand(req, res, next) {
    try {
      const brand = await this.catalogService.createBrand(req.body);
      return res.status(201).json({
        status: 'success',
        data: brand,
      });
    } catch (err) {
      next(err);
    }
  }

  async getProducts(req, res, next) {
    try {
      const { categoryId, brandId, search, limit, offset } = req.query;
      const result = await this.catalogService.getCatalogProducts({
        categoryId,
        brandId,
        search,
        limit,
        offset,
      });
      return res.status(200).json({
        status: 'success',
        data: result.products,
        meta: { total: result.total },
      });
    } catch (err) {
      next(err);
    }
  }

  async getProductById(req, res, next) {
    try {
      const { productId } = req.params;
      const product = await this.catalogService.getCatalogProductById(productId);
      return res.status(200).json({
        status: 'success',
        data: product,
      });
    } catch (err) {
      next(err);
    }
  }

  async createProduct(req, res, next) {
    try {
      const product = await this.catalogService.createCatalogProduct(req.body);
      return res.status(201).json({
        status: 'success',
        data: product,
      });
    } catch (err) {
      next(err);
    }
  }

  async createVariant(req, res, next) {
    try {
      const { productId } = req.params;
      const variant = await this.catalogService.createCatalogVariant(productId, req.body);
      return res.status(201).json({
        status: 'success',
        data: variant,
      });
    } catch (err) {
      next(err);
    }
  }

  async addIdentifier(req, res, next) {
    try {
      const identifier = await this.catalogService.addProductIdentifier(req.body);
      return res.status(201).json({
        status: 'success',
        data: identifier,
      });
    } catch (err) {
      next(err);
    }
  }

  async lookupByBarcode(req, res, next) {
    try {
      const result = await this.catalogService.lookupByBarcode(req.params.barcode);
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = CatalogController;

