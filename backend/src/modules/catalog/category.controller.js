// =========================================================================
// ONE KEEP — Category Controller
// =========================================================================

class CategoryController {
  /**
   * @param {import('./category.service')} categoryService
   */
  constructor(categoryService) {
    this.categoryService = categoryService;
  }

  async getTree(req, res, next) {
    try {
      const { verticalType, onlyEnabled } = req.query;
      const tree = await this.categoryService.getCategoryTree({
        verticalType,
        onlyEnabled: onlyEnabled !== 'false',
      });
      if (onlyEnabled !== 'false') {
        res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
      }
      return res.status(200).json({
        status: 'success',
        data: tree,
      });
    } catch (err) {
      next(err);
    }
  }

  async getById(req, res, next) {
    try {
      const { categoryId } = req.params;
      const category = await this.categoryService.getCategoryById(categoryId);
      return res.status(200).json({
        status: 'success',
        data: category,
      });
    } catch (err) {
      next(err);
    }
  }

  async create(req, res, next) {
    try {
      const category = await this.categoryService.createCategory(req.body);
      return res.status(201).json({
        status: 'success',
        data: category,
      });
    } catch (err) {
      next(err);
    }
  }

  async update(req, res, next) {
    try {
      const { categoryId } = req.params;
      const category = await this.categoryService.updateCategory(categoryId, req.body);
      return res.status(200).json({
        status: 'success',
        data: category,
      });
    } catch (err) {
      next(err);
    }
  }

  async addAttribute(req, res, next) {
    try {
      const { categoryId } = req.params;
      const attribute = await this.categoryService.addAttributeDefinition(categoryId, req.body);
      return res.status(201).json({
        status: 'success',
        data: attribute,
      });
    } catch (err) {
      next(err);
    }
  }

  async delete(req, res, next) {
    try {
      const { categoryId } = req.params;
      const actorUserId = req.auth ? req.auth.userId : (req.user?.id || null);
      const result = await this.categoryService.deleteCategory(categoryId, actorUserId);
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async softDisable(req, res, next) {
    try {
      const { categoryId } = req.params;
      const actorUserId = req.auth ? req.auth.userId : (req.user?.id || null);
      const result = await this.categoryService.softDisableCategory(categoryId, actorUserId);
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async merge(req, res, next) {
    try {
      const { sourceCategoryId, targetCategoryId } = req.body;
      const actorUserId = req.auth ? req.auth.userId : (req.user?.id || null);
      const result = await this.categoryService.mergeCategories(sourceCategoryId, targetCategoryId, actorUserId);
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async propose(req, res, next) {
    try {
      const proposedByUserId = req.auth ? req.auth.userId : (req.user?.id || req.body.proposedByUserId);
      const result = await this.categoryService.proposeCategoryChange({
        ...req.body,
        proposedByUserId,
      });
      return res.status(201).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async requestCategory(req, res, next) {
    try {
      const requestedByUserId = req.auth ? req.auth.userId : (req.user?.id || req.body.requestedByUserId);
      const vendorId = req.vendorId || req.body.vendorId;
      const result = await this.categoryService.requestMissingCategory({
        ...req.body,
        vendorId,
        requestedByUserId,
      });
      return res.status(201).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async approveProposal(req, res, next) {
    try {
      const adminUserId = req.auth ? req.auth.userId : (req.user?.id || req.body.adminUserId);
      const { proposalId } = req.params;
      const result = await this.categoryService.approveCategoryProposal({
        ...req.body,
        proposalId,
        adminUserId,
      });
      return res.status(201).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = CategoryController;

