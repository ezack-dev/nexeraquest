const API_BASE = '/api';

let apiSessionToken: string | null =
  typeof window !== 'undefined' ? window.localStorage.getItem('nexera_tg_session') : null;

export function setApiSessionToken(token: string | null) {
  apiSessionToken = token;
}

export async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const url = `${API_BASE}${endpoint}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(apiSessionToken ? { Authorization: `Bearer ${apiSessionToken}` } : {}),
      ...options.headers,
    },
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || `HTTP error ${response.status}`);
  }
  return data;
}

export const api = {
  // Auth
  getAuthConfig: () =>
    request<{
      botUsername: string | null;
      telegramAuthConfigured: boolean;
      demoModeEnabled: boolean;
      adminPasscodeEnabled?: boolean;
      referralBonusEnabled?: boolean;
      referralBonusAmount?: number;
    }>('/auth/config'),

  authTelegram: (data: { initData?: string; mockUser?: any; referralCode?: string }) =>
    request<{ user: any; authMode?: string; sessionToken?: string }>('/auth/telegram', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  authTelegramWidget: (data: { widgetData: any; referralCode?: string }) =>
    request<{ user: any; authMode: string; sessionToken: string }>('/auth/telegram-widget', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  authSession: (sessionToken: string) =>
    request<{ user: any; authMode: string }>('/auth/session', {
      method: 'POST',
      body: JSON.stringify({ sessionToken }),
    }),

  adminLogin: (passcode: string) =>
    request<{ user: any; authMode: string; sessionToken: string }>('/auth/admin-login', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    }),

  // Campaigns
  getCampaigns: (
    category?: string,
    search?: string,
    minReward?: number,
    status?: string,
    projectId?: string,
    proofType?: string,
    sort?: string
  ) => {
    const params = new URLSearchParams();
    if (category && category !== 'ALL') params.append('category', category);
    if (proofType && proofType !== 'ALL') params.append('proofType', proofType);
    if (sort && sort !== 'newest') params.append('sort', sort);
    if (search) params.append('search', search);
    if (minReward) params.append('minReward', minReward.toString());
    if (status) params.append('status', status);
    if (projectId) params.append('projectId', projectId);
    return request<any[]>(`/campaigns?${params.toString()}`);
  },

  getProjects: () => request<any[]>('/campaigns/projects/list'),

  createProject: (data: {
    name: string;
    description?: string;
    website?: string;
    telegramChannel?: string;
    twitterHandle?: string;
    contactEmail?: string;
  }) =>
    request<any>('/campaigns/projects', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getCampaign: (id: string) => request<any>(`/campaigns/${id}`),

  createCampaign: (data: any) =>
    request<any>('/campaigns', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateCampaign: (id: string, data: any) =>
    request<any>(`/campaigns/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  fundCampaign: (id: string, depositRef?: string) =>
    request<any>(`/campaigns/${id}/fund`, {
      method: 'POST',
      body: JSON.stringify({ depositRef }),
    }),

  getCampaignTelemetry: (id: string) => request<any>(`/campaigns/${id}/telemetry`),

  exportParticipants: (id: string) => request<any>(`/campaigns/${id}/export`),

  closeCampaign: (id: string) =>
    request<any>(`/campaigns/${id}/close`, {
      method: 'POST',
    }),

  deleteCampaign: (id: string) =>
    request<any>(`/campaigns/${id}`, {
      method: 'DELETE',
    }),

  pauseCampaign: (id: string) =>
    request<any>(`/campaigns/${id}/pause`, {
      method: 'POST',
    }),

  resumeCampaign: (id: string) =>
    request<any>(`/campaigns/${id}/resume`, {
      method: 'POST',
    }),

  topUpCampaign: (id: string, additionalSlots: number, depositRef?: string) =>
    request<any>(`/campaigns/${id}/topup`, {
      method: 'POST',
      body: JSON.stringify({ additionalSlots, depositRef }),
    }),

  // Tasks
  startTask: (campaignId: string, userId: string) =>
    request<any>('/tasks/start', {
      method: 'POST',
      body: JSON.stringify({ campaignId, userId }),
    }),

  verifyTask: (taskId: string, payload?: string, proofType?: string) =>
    request<any>(`/tasks/${taskId}/verify`, {
      method: 'POST',
      body: JSON.stringify({ payload, ...(proofType ? { proofType } : {}) }),
    }),

  getUserTasks: (userId: string) => request<any[]>(`/tasks/user/${userId}`),

  // Contributor User
  getUserProfile: (userId: string) => request<any>(`/user/profile/${userId}`),

  bindXHandle: (xHandle: string) =>
    request<{ success: boolean; xHandle: string; xVerified?: boolean; message: string }>('/user/x-handle', {
      method: 'POST',
      body: JSON.stringify({ xHandle }),
    }),

  verifyXBio: () =>
    request<{ success: boolean; verified: boolean; xHandle: string; xVerified: boolean; trustScore?: number; message: string }>(
      '/user/x-handle/verify-bio',
      { method: 'POST' }
    ),

  getLeaderboard: () => request<any[]>('/user/leaderboard'),

  getUserBalance: (userId: string) => request<any>(`/user/balance/${userId}`),

  requestWithdrawal: (data: { userId: string; amount: number; destinationAddress: string; network: string }) =>
    request<any>('/user/withdraw', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Admin
  getAdminOverview: () => request<any>('/admin/overview'),
  getPendingCampaigns: () => request<any[]>('/admin/campaigns/pending'),
  reviewCampaign: (id: string, action: 'APPROVE' | 'REJECT', reason?: string) =>
    request<any>(`/admin/campaigns/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ action, reason }),
    }),

  getPendingProofs: () => request<any[]>('/admin/proofs/pending'),
  decisionProof: (id: string, decision: 'APPROVE' | 'REJECT', reason?: string) =>
    request<any>(`/admin/proofs/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, reason }),
    }),

  getPendingWithdrawals: () => request<any[]>('/admin/withdrawals/pending'),
  authorizeWithdrawal: (id: string, txHash?: string) =>
    request<any>(`/admin/withdrawals/${id}/authorize`, {
      method: 'POST',
      body: JSON.stringify({ txHash }),
    }),

  rejectWithdrawal: (id: string, reason?: string) =>
    request<any>(`/admin/withdrawals/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  getFraudCases: () => request<any[]>('/admin/fraud/cases'),
  resolveFraudCase: (id: string, action: 'CLEARED' | 'BANNED', notes?: string) =>
    request<any>(`/admin/fraud/cases/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ action, notes }),
    }),

  getLedgerAudit: () => request<any>('/admin/ledger/audit'),
  getAdminLedgerEntries: (limit = 200) => request<any[]>(`/admin/ledger/entries?limit=${limit}`),
  getAdminUsers: (q?: string, status?: string) => {
    const params = new URLSearchParams();
    if (q) params.append('q', q);
    if (status && status !== 'ALL') params.append('status', status);
    return request<any[]>(`/admin/users?${params.toString()}`);
  },
  updateAdminUserStatus: (id: string, status: 'ACTIVE' | 'FROZEN' | 'SUSPENDED', reason?: string) =>
    request<any>(`/admin/users/${id}/status`, {
      method: 'POST',
      body: JSON.stringify({ status, reason }),
    }),
  updateAdminUserXHandle: (id: string, xHandle: string | null) =>
    request<any>(`/admin/users/${id}/x-handle`, {
      method: 'POST',
      body: JSON.stringify({ xHandle }),
    }),
  getAdminAuditEvents: (limit = 50) => request<any[]>(`/admin/audit-events?limit=${limit}`),

  getAdminSettings: () =>
    request<{ referralBonusEnabled: boolean; referralBonusAmount: number; updatedAt?: string }>(
      '/admin/settings'
    ),

  updateReferralSettings: (data: { enabled: boolean; bonusAmount: number }) =>
    request<{ success: boolean; message: string; settings: any }>('/admin/settings/referral', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  // Health & Monitor
  getHealth: async (): Promise<{
    ok: boolean;
    statusCode: number;
    latencyMs: number;
    data: any;
  }> => {
    const started = performance.now();
    try {
      const response = await fetch(`${API_BASE}/health`, {
        method: 'GET',
        cache: 'no-store',
      });
      const latencyMs = Math.max(1, Math.round(performance.now() - started));
      const data = await response.json().catch(() => ({}));
      return { ok: response.ok, statusCode: response.status, latencyMs, data };
    } catch (err: any) {
      const latencyMs = Math.max(1, Math.round(performance.now() - started));
      return {
        ok: false,
        statusCode: 0,
        latencyMs,
        data: { status: 'unhealthy', database: 'disconnected', error: err?.message || 'Network error' },
      };
    }
  },
};
