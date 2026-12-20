export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  user: { id: string; email: string; name: string; role: 'admin' | 'trainer' };
}

const STORAGE_KEY = 'presence_auth';

export function getStoredAuth(): AuthTokens | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthTokens) : null;
  } catch {
    return null;
  }
}

export function setStoredAuth(auth: AuthTokens | null): void {
  if (!auth) {
    localStorage.removeItem(STORAGE_KEY);
  } else {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(auth));
  }
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail: string;

  constructor(status: number, code: string, detail: string) {
    super(detail);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '';

async function refreshAccessToken(current: AuthTokens): Promise<AuthTokens | null> {
  const res = await fetch(`${API_BASE}/v1/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: current.refreshToken }),
  });
  if (!res.ok) {
    setStoredAuth(null);
    return null;
  }
  const data = (await res.json()) as { accessToken: string; refreshToken: string };
  const next: AuthTokens = {
    ...current,
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
  };
  setStoredAuth(next);
  return next;
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  retryOn401 = true,
): Promise<T> {
  const auth = getStoredAuth();
  const headers = new Headers(init.headers);
  if (auth) {
    headers.set('Authorization', `Bearer ${auth.accessToken}`);
  }
  if (!(init.body instanceof FormData) && init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });

  if (res.status === 401 && retryOn401 && auth) {
    const refreshed = await refreshAccessToken(auth);
    if (refreshed) {
      return apiFetch<T>(path, init, false);
    }
  }

  if (!res.ok) {
    let code = 'ERROR';
    let detail = res.statusText || 'Request failed';
    try {
      const body = (await res.json()) as { code?: string; detail?: string };
      if (body.code) code = body.code;
      if (body.detail) detail = body.detail;
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiError(res.status, code, detail);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  const ct = res.headers.get('content-type') ?? '';
  if (ct.includes('text/csv')) {
    return (await res.text()) as T;
  }
  return (await res.json()) as T;
}

export async function downloadCsv(path: string, filename: string): Promise<void> {
  const csv = await apiFetch<string>(path);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
