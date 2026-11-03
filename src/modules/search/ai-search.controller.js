// =========================================================================
// ONE KEEP — AI Search Controller
// =========================================================================

class AiSearchController {
  /**
   * @param {import('./ai-search.service')} aiSearchService
   */
  constructor(aiSearchService) {
    this.aiSearchService = aiSearchService;
  }

  async search(req, res, next) {
    try {
      const { q, limit, offset, lat, lng, sessionId } = req.query;
      const result = await this.aiSearchService.executeAiSearch({
        query: q || '',
        userId: req.auth ? req.auth.userId : null,
        sessionId,
        latitude: lat ? parseFloat(lat) : null,
        longitude: lng ? parseFloat(lng) : null,
        limit: limit ? parseInt(limit, 10) : 20,
        offset: offset ? parseInt(offset, 10) : 0,
      });

      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async autocomplete(req, res, next) {
    try {
      const { q, limit } = req.query;
      const suggestions = await this.aiSearchService.getAutocompleteSuggestions(q || '', {
        limit: limit ? parseInt(limit, 10) : 8,
      });

      return res.status(200).json({
        status: 'success',
        data: suggestions,
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = AiSearchController;

