const API_BASE =
  import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000";

const ACCESS_TOKEN_KEY = "guardian_token";
const CSRF_COOKIE = "guardian_csrf";

export type CurrentUser = {
  id: string;
  username: string;
  email: string;
  role: string;
};

let cachedUserPromise: Promise<CurrentUser> | null = null;
let cachedToken: string | null = null;

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function getAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function isDemoSession(token: string | null = getAccessToken()): boolean {
  return !!token && token.startsWith("demo");
}

export function clearSession(): void {
  cachedUserPromise = null;
  cachedToken = null;
  if (typeof window === "undefined") return;
  localStorage.removeItem(ACCESS_TOKEN_KEY);
}

export async function getCurrentUserCached(): Promise<CurrentUser> {
  const token = getAccessToken();
  if (!token || token !== cachedToken || !cachedUserPromise) {
    cachedToken = token;
    cachedUserPromise = apiFetch("/api/auth/me").catch((err) => {
      cachedUserPromise = null;
      cachedToken = null;
      throw err;
    });
  }
  return cachedUserPromise;
}

function getCsrfToken(): string {
  if (typeof document === "undefined") return "";
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith(`${CSRF_COOKIE}=`));
  return match ? decodeURIComponent(match.split("=")[1] ?? "") : "";
}

function redirectToLogin(): void {
  if (typeof window === "undefined") return;
  if (window.location.pathname !== "/login") {
    window.location.href = "/login";
  }
}

let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const response = await fetch(`${API_BASE}/api/auth/refresh`, {
          method: "POST",
          headers: { "X-CSRF-Token": getCsrfToken() },
        });

        if (!response.ok) return null;

        const data = await response.json().catch(() => null);
        if (!data?.access_token) return null;

        localStorage.setItem(ACCESS_TOKEN_KEY, data.access_token);
        return data.access_token as string;
      } catch {
        return null;
      } finally {
        setTimeout(() => {
          refreshPromise = null;
        }, 0);
      }
    })();
  }

  return refreshPromise;
}

export async function logout(): Promise<void> {
  try {
    await fetch(`${API_BASE}/api/auth/logout`, {
      method: "POST",
    });
  } catch {
    // Server unreachable — still clear local state below.
  } finally {
    clearSession();
  }
}

async function request(
  path: string,
  options: RequestInit,
  token: string | null
): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...(typeof FormData !== "undefined" && options.body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
}

export async function apiFetch(
  path: string,
  options: RequestInit = {}
) {
  const token = getAccessToken();

  let response = await request(path, options, token);

  if (response.status === 401 && token && !isDemoSession(token)) {
    const newToken = await refreshAccessToken();

    if (newToken) {
      response = await request(path, options, newToken);

      if (response.status === 401) {
        clearSession();
        redirectToLogin();
      }
    } else {
      clearSession();
      redirectToLogin();
      const data = await response.json().catch(() => null);
      throw new ApiError(
        data?.detail ?? "Session expired. Please sign in again.",
        401
      );
    }
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(
      data?.detail ?? `Request failed (${response.status})`,
      response.status
    );
  }

  return data;
}
