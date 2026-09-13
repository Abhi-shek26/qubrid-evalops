export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000";

const TOKEN_KEY = "evalops_token";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export function isLoggedIn(): boolean {
  return getToken() !== null;
}

export function authHeaders(): Record<string, string> {
  const token = getToken();
  return { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

export interface ApiErrorShape {
  success: false;
  message: string;
  errors?: {
    fieldErrors?: Record<string, string[]>;
    formErrors?: string[];
  };
}

export class ApiError extends Error {
  status: number;
  fieldErrors: Record<string, string[]>;

  constructor(status: number, message: string, fieldErrors: Record<string, string[]> = {}) {
    super(message);
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

/** Extract a human-readable message from any fetch failure. */
export function getApiErrorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (error instanceof ApiError) return error.message || fallback;
  if (error instanceof Error) return error.message || fallback;
  return fallback;
}

interface ApiFetchOptions extends Omit<RequestInit, "headers"> {
  auth?: boolean;
  headers?: Record<string, string>;
}

/**
 * Shared fetch wrapper:
 * - prefixes API_URL
 * - attaches auth headers when `auth: true`
 * - clears the session + redirects to /login on 401
 * - throws ApiError with fieldErrors for form mapping
 */
export async function apiFetch<T = unknown>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const { auth = false, headers: extraHeaders, ...init } = options;
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(auth ? authHeaders() : {}), ...(extraHeaders ?? {}) },
    });
  } catch {
    throw new ApiError(0, "Cannot reach the API. Check your connection and try again.");
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    if (res.status === 401 && auth && typeof window !== "undefined") {
      clearToken();
      if (!window.location.pathname.startsWith("/login")) window.location.href = "/login?expired=1";
    }
    const body = (data ?? {}) as Partial<ApiErrorShape>;
    throw new ApiError(
      res.status,
      body.message || `Request failed (${res.status})`,
      body.errors?.fieldErrors ?? {}
    );
  }

  return (data as { success: boolean; data: T }).data ?? (data as T);
}
