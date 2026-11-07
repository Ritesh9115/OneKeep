// =========================================================================
// WYNKIE — Stories API Service (Part 14)
// Fetches active 24h stories from backend with view tracking and creation
// =========================================================================

import { apiRequest } from './apiClient';
import { DEMO_STORIES } from '../../config/demoData';

export const storyService = {
  /**
   * Fetch active, non-expired stories
   */
  async listStories(params = {}, signal) {
    try {
      const res = await apiRequest('/stories', {
        method: 'GET',
        params,
        signal,
      });
      if (res && res.data && res.data.stories) {
        return res.data.stories;
      }
    } catch (err) {
      if (!import.meta.env.PROD && import.meta.env.VITE_DEMO_MODE === 'true') {
        return DEMO_STORIES.map((s) => ({ ...s, isDemo: true }));
      }
      throw err;
    }

    if (!import.meta.env.PROD && import.meta.env.VITE_DEMO_MODE === 'true') {
      return DEMO_STORIES.map((s) => ({ ...s, isDemo: true }));
    }
    return [];
  },

  /**
   * Record a view on a story
   */
  async recordView(storyId) {
    try {
      return await apiRequest(`/stories/${storyId}/view`, {
        method: 'POST',
      });
    } catch {
      // Non-blocking for UI
      return { viewed: true };
    }
  },

  /**
   * Create an ephemeral story (24-hour expiration)
   */
  async createStory(payload) {
    const res = await apiRequest('/stories', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  },

  /**
   * Delete story (owner or admin only)
   */
  async deleteStory(storyId) {
    return apiRequest(`/stories/${storyId}`, {
      method: 'DELETE',
    });
  },
};

