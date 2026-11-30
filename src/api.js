const BASE_URL = '';
const AUTH_STORAGE_KEY = 'cg_v3_auth_session';

let inFlightRefresh = null;
const authExpiredListeners = new Set();

export function getStoredAuthSession() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveStoredAuthSession(session) {
  if (typeof window === 'undefined' || !session) return null;
  const existing = getStoredAuthSession() || {};
  const merged = {
    ...existing,
    ...session,
  };
  try {
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage quota errors
  }
  return merged;
}

export function clearStoredAuthSession() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function subscribeAuthExpired(listener) {
  authExpiredListeners.add(listener);
  return () => authExpiredListeners.delete(listener);
}

function notifyAuthExpired() {
  for (const listener of authExpiredListeners) {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  }
}

async function refreshAccessTokenSingleFlight() {
  if (inFlightRefresh) return inFlightRefresh;
  const current = getStoredAuthSession();
  if (!current?.refreshToken) return null;

  inFlightRefresh = (async () => {
    try {
      const res = await fetch(`${BASE_URL}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: current.refreshToken }),
      });
      const payload = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) {
        clearStoredAuthSession();
        notifyAuthExpired();
        return null;
      }
      if (!res.ok || !payload?.accessToken) {
        return null;
      }
      return saveStoredAuthSession(payload);
    } catch {
      // Network unreachable (offline mode) — preserve session for offline fallback
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

export async function apiRequest(
  endpoint,
  {
    method = 'GET',
    body = null,
    headers = {},
    user = null,
    idempotencyKey = null,
    expectedVersion = null,
    skipAuthRefresh = false,
    useBearer = true,
  } = {},
) {
  const sendFetch = async (overrideToken = null) => {
    const reqHeaders = {
      'Content-Type': 'application/json',
      ...headers,
    };

    const stored = getStoredAuthSession();
    const bearerToken = overrideToken || (useBearer ? stored?.accessToken : null);

    if (bearerToken) {
      reqHeaders.Authorization = `Bearer ${bearerToken}`;
      const orgId = user?.org_id || stored?.user?.org_id;
      if (orgId && !reqHeaders['X-Org-Id']) {
        reqHeaders['X-Org-Id'] = orgId;
      }
    } else if (user && user.id) {
      reqHeaders['x-user-id'] = user.id;
      if (user.org_id && !reqHeaders['X-Org-Id']) {
        reqHeaders['X-Org-Id'] = user.org_id;
      }
    }

    if (idempotencyKey) {
      reqHeaders['idempotency-key'] = idempotencyKey;
    }
    if (expectedVersion !== null && expectedVersion !== undefined) {
      reqHeaders['x-expected-version'] = String(expectedVersion);
    }

    const options = {
      method,
      headers: reqHeaders,
    };

    if (body !== null && body !== undefined && ['POST', 'PUT', 'PATCH'].includes(method)) {
      options.body = JSON.stringify(body);
    }

    return fetch(`${BASE_URL}${endpoint}`, options);
  };

  let res = await sendFetch();
  if (res.status === 401 && useBearer && !skipAuthRefresh && getStoredAuthSession()?.refreshToken) {
    const refreshed = await refreshAccessTokenSingleFlight();
    if (refreshed?.accessToken) {
      res = await sendFetch(refreshed.accessToken);
    }
  }

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const errorMsg =
      data.error?.message || data.error?.code || data.message || `Request failed with status ${res.status}`;
    const error = new Error(errorMsg);
    error.status = res.status;
    error.code = data.error?.code;
    error.data = data;
    throw error;
  }

  return data;
}

export const api = {
  // --- Auth & Session ---
  signup: async (payload) => {
    const data = await apiRequest('/api/auth/signup', {
      method: 'POST',
      body: payload,
      useBearer: false,
      skipAuthRefresh: true,
    });
    if (data?.accessToken) saveStoredAuthSession(data);
    return data;
  },
  login: async (payload) => {
    const data = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: payload,
      useBearer: false,
      skipAuthRefresh: true,
    });
    if (data?.accessToken) saveStoredAuthSession(data);
    return data;
  },
  loginWithGoogle: async (payload) => {
    const data = await apiRequest('/api/auth/google', {
      method: 'POST',
      body: payload,
      useBearer: false,
      skipAuthRefresh: true,
    });
    if (data?.accessToken) saveStoredAuthSession(data);
    return data;
  },
  demoLogin: async (userId, orgId = null) => {
    const data = await apiRequest('/api/auth/demo-login', {
      method: 'POST',
      body: { user_id: userId, ...(orgId ? { org_id: orgId } : {}) },
      useBearer: false,
      skipAuthRefresh: true,
    });
    if (data?.accessToken) saveStoredAuthSession(data);
    return data;
  },
  refreshSession: async () => refreshAccessTokenSingleFlight(),
  logout: async () => {
    const current = getStoredAuthSession();
    try {
      await apiRequest('/api/auth/logout', {
        method: 'POST',
        body: { refresh_token: current?.refreshToken || null },
        useBearer: false,
        skipAuthRefresh: true,
      });
    } finally {
      clearStoredAuthSession();
    }
    return { success: true };
  },
  logoutAll: async () => {
    try {
      await apiRequest('/api/auth/logout-all', { method: 'POST' });
    } finally {
      clearStoredAuthSession();
    }
    return { success: true };
  },
  getMe: () => apiRequest('/api/auth/me'),
  switchOrganization: async (orgId) => {
    const current = getStoredAuthSession();
    const data = await apiRequest('/api/auth/switch-org', {
      method: 'POST',
      body: { org_id: orgId, refresh_token: current?.refreshToken || null },
    });
    if (data?.accessToken) saveStoredAuthSession(data);
    return data;
  },
  verifyEmail: (token) =>
    apiRequest('/api/auth/verify-email', {
      method: 'POST',
      body: { token },
      useBearer: false,
      skipAuthRefresh: true,
    }),
  forgotPassword: (email) =>
    apiRequest('/api/auth/forgot-password', {
      method: 'POST',
      body: { email },
      useBearer: false,
      skipAuthRefresh: true,
    }),
  resetPassword: (token, newPassword) =>
    apiRequest('/api/auth/reset-password', {
      method: 'POST',
      body: { token, new_password: newPassword },
      useBearer: false,
      skipAuthRefresh: true,
    }),
  deleteAccount: async () => {
    const data = await apiRequest('/api/auth/account', { method: 'DELETE' });
    clearStoredAuthSession();
    return data;
  },

  // --- Organizations, Teams & Invites ---
  getRolesMatrix: () => apiRequest('/api/orgs/roles-matrix', { useBearer: false, skipAuthRefresh: true }),
  getCurrentOrganization: () => apiRequest('/api/orgs/current'),
  updateOrganization: (patch) => apiRequest('/api/orgs/current', { method: 'PATCH', body: patch }),
  deleteOrganization: async () => {
    const res = await apiRequest('/api/orgs/current', { method: 'DELETE' });
    clearStoredAuthSession();
    return res;
  },
  listTeams: () => apiRequest('/api/orgs/teams'),
  createTeam: (payload) => apiRequest('/api/orgs/teams', { method: 'POST', body: payload }),
  listMembers: () => apiRequest('/api/orgs/members'),
  updateMember: (userId, patch) => apiRequest(`/api/orgs/members/${userId}`, { method: 'PATCH', body: patch }),
  listInvitations: () => apiRequest('/api/orgs/invitations'),
  createInvitation: (payload) => apiRequest('/api/orgs/invitations', { method: 'POST', body: payload }),
  revokeInvitation: (inviteId) => apiRequest(`/api/orgs/invitations/${inviteId}`, { method: 'DELETE' }),
  acceptInvitation: (inviteToken) =>
    apiRequest('/api/orgs/invitations/accept', { method: 'POST', body: { invite_token: inviteToken } }),

  // --- Core Workspace API ---
  getUsers: () => apiRequest('/api/users'),
  getCampaigns: (params = {}, user) => {
    const q = new URLSearchParams(params).toString();
    return apiRequest(`/api/campaigns${q ? '?' + q : ''}`, { user });
  },
  getCampaign: (id, user) => apiRequest(`/api/campaigns/${id}`, { user }),
  createCampaign: (data, user) => apiRequest('/api/campaigns', { method: 'POST', body: data, user }),
  updateCampaign: (id, data, user, expectedVersion) =>
    apiRequest(`/api/campaigns/${id}`, { method: 'PUT', body: data, user, expectedVersion }),
  acquireLock: (id, user) => apiRequest(`/api/campaigns/${id}/lock`, { method: 'POST', user }),
  releaseLock: (id, user) => apiRequest(`/api/campaigns/${id}/lock`, { method: 'DELETE', user }),
  submitCampaign: (id, user, idempotencyKey) =>
    apiRequest(`/api/campaigns/${id}/submit`, { method: 'POST', user, idempotencyKey }),
  approveCampaign: (id, data, user) => apiRequest(`/api/campaigns/${id}/approve`, { method: 'POST', body: data, user }),
  requestChanges: (id, data, user) =>
    apiRequest(`/api/campaigns/${id}/request-changes`, { method: 'POST', body: data, user }),
  rejectCampaign: (id, data, user) => apiRequest(`/api/campaigns/${id}/reject`, { method: 'POST', body: data, user }),
  scheduleCampaign: (id, data, user) =>
    apiRequest(`/api/campaigns/${id}/schedule`, { method: 'POST', body: data, user }),
  unscheduleCampaign: (id, user) => apiRequest(`/api/campaigns/${id}/schedule`, { method: 'DELETE', user }),
  completeCampaign: (id, user) => apiRequest(`/api/campaigns/${id}/complete`, { method: 'POST', user }),
  getVersions: (id, user) => apiRequest(`/api/campaigns/${id}/versions`, { user }),
  getDecisions: (id, user) => apiRequest(`/api/campaigns/${id}/decisions`, { user }),
  getDiscussions: (id, user) => apiRequest(`/api/campaigns/${id}/discussions`, { user }),
  postDiscussion: (id, data, user) =>
    apiRequest(`/api/campaigns/${id}/discussions`, { method: 'POST', body: data, user }),
  getNotifications: (user) => apiRequest('/api/notifications', { user }),
  markNotificationRead: (id, user) => apiRequest(`/api/notifications/${id}/read`, { method: 'POST', user }),
  markAllNotificationsRead: (user) => apiRequest('/api/notifications/read-all', { method: 'POST', user }),
  getAnalytics: (channel, user) => apiRequest(`/api/analytics${channel ? '?channel=' + channel : ''}`, { user }),
  getCalendar: (user) => apiRequest('/api/calendar', { user }),
  getAudit: (campaignId, user) => apiRequest(`/api/audit${campaignId ? '?campaign_id=' + campaignId : ''}`, { user }),
  getDiagnostics: (user, params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiRequest(`/api/diagnostics${q ? '?' + q : ''}`, { user });
  },
  getOutbox: (user) => apiRequest('/api/outbox', { user }),
  processOutbox: (user) => apiRequest('/api/outbox/process', { method: 'POST', user }),
  toggleEmailFailure: (failing, user) =>
    apiRequest('/api/outbox/toggle-email-failure', { method: 'POST', body: { failing }, user }),
  toggleGeminiFailure: (failing, user) =>
    apiRequest('/api/ai/toggle-failure', { method: 'POST', body: { failing }, user }),
  draftAI: (data, user) => apiRequest('/api/ai/draft', { method: 'POST', body: data, user }),
  summarizeAI: (data, user) => apiRequest('/api/ai/summarize', { method: 'POST', body: data, user }),
  runTests: (user) => apiRequest('/api/test/run-all', { method: 'POST', user }),
  seedData: (user) => apiRequest('/api/seed', { method: 'POST', user }),
};
