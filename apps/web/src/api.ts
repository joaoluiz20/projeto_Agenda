export type TenantInfo = {
  slug: string;
  name: string;
};

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  permissions: string[];
};

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const CSRF_COOKIE_NAMES = ['csrf', '__Host-csrf'];
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CSRF_PATH = '/api/auth/csrf';

function readCookie(name: string): string | null {
  const prefix = `${name}=`;

  for (const entry of document.cookie.split(';')) {
    const trimmed = entry.trim();

    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }

  return null;
}

function readCsrfToken(): string | null {
  for (const name of CSRF_COOKIE_NAMES) {
    const value = readCookie(name);

    if (value !== null && value.length > 0) {
      return value;
    }
  }

  return null;
}

async function ensureCsrfToken(): Promise<string> {
  const existing = readCsrfToken();

  if (existing !== null) {
    return existing;
  }

  const response = await fetch(CSRF_PATH, { credentials: 'include' });

  if (!response.ok) {
    throw new ApiError('Não foi possível iniciar a sessão.', response.status);
  }

  const body = (await response.json()) as { csrfToken?: string };
  const token = body.csrfToken ?? readCsrfToken();

  if (!token) {
    throw new ApiError('Não foi possível iniciar a sessão.', response.status);
  }

  return token;
}

function parseBody(text: string): unknown {
  if (text.length === 0) {
    return null;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function errorMessage(payload: unknown, status: number): string {
  if (payload !== null && typeof payload === 'object' && 'error' in payload) {
    const value = (payload as { error?: unknown }).error;

    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }

  return status >= 500
    ? 'Erro interno do servidor.'
    : 'Não foi possível concluir a solicitação.';
}

export type RequestOptions = {
  method?: string;
  body?: unknown;
};

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { accept: 'application/json' };
  let body: string | undefined;

  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  if (MUTATING_METHODS.has(method)) {
    headers['x-csrf-token'] = await ensureCsrfToken();
  }

  const response = await fetch(path, { method, headers, body, credentials: 'include' });
  const payload = parseBody(await response.text());

  if (!response.ok) {
    throw new ApiError(errorMessage(payload, response.status), response.status);
  }

  return payload as T;
}

export function fetchTenant(): Promise<TenantInfo> {
  return apiRequest<TenantInfo>('/api/public/tenant');
}

export function fetchCurrentUser(): Promise<SessionUser> {
  return apiRequest<SessionUser>('/api/auth/me');
}

export function login(email: string, password: string): Promise<SessionUser> {
  return apiRequest<SessionUser>('/api/auth/login', {
    method: 'POST',
    body: { email, password }
  });
}

export function register(name: string, email: string, password: string): Promise<SessionUser> {
  return apiRequest<SessionUser>('/api/auth/register', {
    method: 'POST',
    body: { name, email, password }
  });
}

export function logout(): Promise<void> {
  return apiRequest<void>('/api/auth/logout', { method: 'POST' });
}

export function requestPasswordReset(email: string): Promise<{ message: string }> {
  return apiRequest<{ message: string }>('/api/auth/password-reset/request', {
    method: 'POST',
    body: { email }
  });
}

export function confirmPasswordReset(token: string, password: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/auth/password-reset/confirm', {
    method: 'POST',
    body: { token, password }
  });
}
