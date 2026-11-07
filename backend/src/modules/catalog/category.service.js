// =========================================================================
// ONE KEEP — Category Taxonomy Service
// =========================================================================

class CategoryService {
  /**
   * @param {import('../../repositories/CategoryRepository')} categoryRepo
   */
  constructor(categoryRepo) {
    this.categoryRepo = categoryRepo;
  }

  async getCategoryTree(options = {}) {
    return this.categoryRepo.getCategoryTree(options);
  }

  async getCategoryById(id) {
    return this.categoryRepo.getCategoryById(id);
  }

  async createCategory(data) {
    return this.categoryRepo.createCategory(data);
  }

  async updateCategory(id, data) {
    return this.categoryRepo.updateCategory(id, data);
  }

  async addAttributeDefinition(categoryId, data) {
    return this.categoryRepo.addAttributeDefinition(categoryId, data);
  }

  async deleteCategory(id, actorUserId = null) {
    return this.categoryRepo.deleteCategory(id, actorUserId);
  }

  async softDisableCategory(id, actorUserId = null) {
    return this.categoryRepo.softDisableCategory(id, actorUserId);
  }

  async mergeCategories(sourceCategoryId, targetCategoryId, actorUserId = null) {
    return this.categoryRepo.mergeCategories(sourceCategoryId, targetCategoryId, actorUserId);
  }

  async proposeCategoryChange(data) {
    return this.categoryRepo.proposeCategoryChange(data);
  }

  async requestMissingCategory(data) {
    return this.categoryRepo.requestMissingCategory(data);
  }

  async approveCategoryProposal(data) {
    return this.categoryRepo.approveCategoryProposal(data);
  }
}

module.exports = CategoryService;

