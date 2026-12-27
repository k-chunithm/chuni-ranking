import type {
  AuthUser,
  ChartHistoryResponse,
  ChartRankingRecord,
  CommitImportResponse,
  ImportSessionItem,
  LatestDiffResponse,
  PublicUserListItem,
  SessionComparisonItem,
  StagingPreviewResponse,
  UserChartList,
  UserDashboardResponse,
} from './types';

const DEFAULT_PROD_API_BASE = 'https://chuni-ranking-worker.k-chunithm.workers.dev';
const API_BASE = (
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.PROD ? DEFAULT_PROD_API_BASE : '')
).replace(/\/$/, '');
const TOKEN_STORAGE_KEY = 'crt_auth_token';
const SITE_ACCESS_STORAGE_KEY = 'chuni_site_access_token';
export const SITE_GATE_LOCKED_EVENT = 'chuni-site-gate-locked';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export function getStoredSiteAccessToken(): string | null {
  return localStorage.getItem(SITE_ACCESS_STORAGE_KEY);
}

export function setStoredSiteAccessToken(token: string | null): void {
  if (token) {
    localStorage.setItem(SITE_ACCESS_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(SITE_ACCESS_STORAGE_KEY);
  }
}

export function getJacketUrl(imageId: string | null | undefined): string {
  if (!imageId) return `${API_BASE}/api/v1/jacket/placeholder.webp`;
  return `${API_BASE}/api/v1/jacket/${encodeURIComponent(imageId)}.webp`;
}

export function getBookmarkletLoaderUrl(): string {
  if (API_BASE) {
    return `${API_BASE}/bm/loader.js`;
  }
  return `${window.location.origin}/bm/loader.js`;
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const siteAccessToken = getStoredSiteAccessToken();
  const headers = new Headers(init?.headers || {});
  if (!headers.has('Content-Type') && init?.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (siteAccessToken) {
    headers.set('X-Site-Access-Token', siteAccessToken);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && data.code === 'SITE_ACCESS_REQUIRED') {
      setStoredSiteAccessToken(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event(SITE_GATE_LOCKED_EVENT));
      }
    }
    throw new ApiError(data.error || `通信エラー (HTTP ${res.status})`, res.status, data.code);
  }
  return data as T;
}

export const api = {
  register(input: {
    username: string;
    password: string;
    displayName?: string;
    isPublic: boolean;
  }) {
    return apiFetch<{ token: string; user: AuthUser }>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  login(input: { username: string; password: string }) {
    return apiFetch<{ token: string; user: AuthUser }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  getMe() {
    return apiFetch<{ user: AuthUser }>('/api/v1/auth/me');
  },

  updateSettings(input: { displayName: string; isPublic: boolean }) {
    return apiFetch<{ success: boolean; user: Pick<AuthUser, 'username' | 'displayName' | 'isPublic'> }>(
      '/api/v1/auth/settings',
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
  },

  changePassword(input: { currentPassword: string; newPassword: string }) {
    return apiFetch<{ success: boolean }>('/api/v1/auth/password', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  resetBinding() {
    return apiFetch<{ success: boolean }>('/api/v1/auth/reset-binding', {
      method: 'POST',
    });
  },

  deleteAccount(password: string) {
    return apiFetch<{ success: boolean }>('/api/v1/auth/account', {
      method: 'DELETE',
      body: JSON.stringify({ password }),
    });
  },

  getStagingPreview(token: string) {
    return apiFetch<StagingPreviewResponse>(`/api/v1/imports/staging/${encodeURIComponent(token)}`);
  },

  commitStaging(importToken: string, forceOverride = false) {
    return apiFetch<CommitImportResponse>('/api/v1/imports/commit', {
      method: 'POST',
      body: JSON.stringify({ importToken, forceOverride }),
    });
  },

  listPublicUsers(q = '', sort = 'total') {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (sort) params.set('sort', sort);
    return apiFetch<{ users: PublicUserListItem[] }>(`/api/v1/users?${params.toString()}`);
  },

  getUserDashboard(username: string) {
    return apiFetch<UserDashboardResponse>(`/api/v1/users/${encodeURIComponent(username)}`);
  },

  getUserRecords(username: string) {
    return apiFetch<{ records: ChartRankingRecord[] }>(
      `/api/v1/users/${encodeURIComponent(username)}/records`
    );
  },

  getChartHistory(username: string, chartId: number) {
    return apiFetch<ChartHistoryResponse>(
      `/api/v1/users/${encodeURIComponent(username)}/charts/${chartId}/history`
    );
  },

  getUserSessions(username: string) {
    return apiFetch<{ sessions: ImportSessionItem[] }>(
      `/api/v1/users/${encodeURIComponent(username)}/sessions`
    );
  },

  getUserLatestDiff(username: string, sessionId?: string) {
    const query = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '';
    return apiFetch<LatestDiffResponse>(
      `/api/v1/users/${encodeURIComponent(username)}/latest-diff${query}`
    );
  },

  compareSessions(username: string, fromSessionId: string, toSessionId: string) {
    const params = new URLSearchParams({ from: fromSessionId, to: toSessionId });
    return apiFetch<{ comparisons: SessionComparisonItem[] }>(
      `/api/v1/users/${encodeURIComponent(username)}/compare?${params.toString()}`
    );
  },

  deleteSession(username: string, sessionId: string) {
    return apiFetch<{ success: boolean }>(
      `/api/v1/users/${encodeURIComponent(username)}/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE' }
    );
  },

  getUserChartLists(username: string) {
    return apiFetch<{ lists: UserChartList[] }>(
      `/api/v1/users/${encodeURIComponent(username)}/lists`
    );
  },

  createUserChartList(username: string, input: { name: string; chartIds: number[] }) {
    return apiFetch<{ list: UserChartList }>(
      `/api/v1/users/${encodeURIComponent(username)}/lists`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
  },

  updateUserChartList(
    username: string,
    listId: string,
    input: { name: string; chartIds: number[] }
  ) {
    return apiFetch<{ list: UserChartList }>(
      `/api/v1/users/${encodeURIComponent(username)}/lists/${encodeURIComponent(listId)}`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
  },

  deleteUserChartList(username: string, listId: string) {
    return apiFetch<{ success: boolean }>(
      `/api/v1/users/${encodeURIComponent(username)}/lists/${encodeURIComponent(listId)}`,
      { method: 'DELETE' }
    );
  },

  syncOfficialSongs() {
    return apiFetch<{ success: boolean; syncedSongs: number; syncedCharts: number }>(
      '/api/v1/songs/sync',
      { method: 'POST' }
    );
  },

  getSiteGateStatus() {
    return apiFetch<{
      required: boolean;
      unlocked: boolean;
      siteAccessToken?: string;
    }>('/api/v1/site-gate/status');
  },

  unlockSiteGate(password: string) {
    return apiFetch<{
      unlocked: boolean;
      siteAccessToken: string | null;
    }>('/api/v1/site-gate/unlock', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },

  getSiteGateAdminConfig() {
    return apiFetch<{
      enabled: boolean;
      source: 'db' | 'env' | 'none';
      hasSavedPassword: boolean;
      updatedAt: string | null;
    }>('/api/v1/site-gate/admin');
  },

  updateSiteGateAdminConfig(input: { enabled: boolean; password?: string }) {
    return apiFetch<{
      success: boolean;
      enabled: boolean;
      hasSavedPassword: boolean;
      updatedAt: string;
      siteAccessToken: string | null;
    }>('/api/v1/site-gate/admin', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
};
