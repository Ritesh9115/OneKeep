import { apiRequest } from './apiClient';

export const groupCartService = {
  async listMyGroupCarts() {
    const res = await apiRequest('/group-carts');
    return res?.data || res;
  },

  async createGroupCart(payload) {
    const res = await apiRequest('/group-carts', { method: 'POST', body: payload });
    return res?.data || res;
  },

  async getGroupCartDetails(groupCartId) {
    const res = await apiRequest(`/group-carts/${groupCartId}`);
    return res?.data || res;
  },

  async createInvite(groupCartId, payload = {}) {
    const res = await apiRequest(`/group-carts/${groupCartId}/invites`, { method: 'POST', body: payload });
    return res?.data || res;
  },

  async respondToInvite(payload) {
    const res = await apiRequest('/group-carts/invites/respond', { method: 'POST', body: payload });
    return res?.data || res;
  },

  async addCartItem(groupCartId, payload) {
    const res = await apiRequest(`/group-carts/${groupCartId}/items`, { method: 'POST', body: payload });
    return res?.data || res;
  },

  async removeCartItem(groupCartId, itemId, expectedVersion) {
    const res = await apiRequest(`/group-carts/${groupCartId}/items/${itemId}`, {
      method: 'DELETE',
      body: { expectedVersion },
    });
    return res?.data || res;
  },

  async getMessages(groupCartId) {
    const res = await apiRequest(`/group-carts/${groupCartId}/messages`);
    return res?.data || res;
  },

  async sendMessage(groupCartId, payload) {
    const res = await apiRequest(`/group-carts/${groupCartId}/messages`, { method: 'POST', body: payload });
    return res?.data || res;
  },

  async reportContent(groupCartId, payload) {
    const res = await apiRequest(`/group-carts/${groupCartId}/reports`, { method: 'POST', body: payload });
    return res?.data || res;
  },

  async initiateCheckout(groupCartId, payload) {
    const res = await apiRequest(`/group-carts/${groupCartId}/checkout`, { method: 'POST', body: payload });
    return res?.data || res;
  },

  async reviseCheckout(groupCartId, payload) {
    const res = await apiRequest(`/group-carts/${groupCartId}/checkout/revise`, { method: 'POST', body: payload });
    return res?.data || res;
  },

  async payContribution(contributionId, payload) {
    const res = await apiRequest(`/group-carts/contributions/${contributionId}/pay`, { method: 'POST', body: payload });
    return res?.data || res;
  },

  async confirmRevision(contributionId, revisionRound) {
    const res = await apiRequest(`/group-carts/contributions/${contributionId}/confirm-revision`, {
      method: 'POST',
      body: { revisionRound },
    });
    return res?.data || res;
  },
};
