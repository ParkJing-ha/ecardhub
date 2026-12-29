type SessionRefreshResult = "authenticated" | "unauthenticated" | "unavailable";

let refreshing: Promise<SessionRefreshResult> | null = null;

/** Keep recovery inside the dashboard, including its current view and event. */
export function safeSessionReturnPath(value: string | null): string {
  if (!value || /[\\\u0000-\u0020\u007f]/.test(value) || value.startsWith("//")) return "/dashboard";
  try {
    const url = new URL(value, "https://session.invalid");
    if (url.origin !== "https://session.invalid" || !value.startsWith("/")
        || (url.pathname !== "/dashboard" && !url.pathname.startsWith("/dashboard/"))) return "/dashboard";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch { return "/dashboard"; }
}

/** Only the browser coordinates rotation; the lock also covers other tabs. */
export async function ensureAuthenticatedSession(): Promise<SessionRefreshResult> {
  if (typeof window === "undefined" || !navigator.locks) return "unauthenticated";
  if (!refreshing) {
    // Some TypeScript DOM lib versions infer LockManager.request as returning
    // Promise<Promise<T>> for an async callback. Awaiting it here keeps the
    // shared promise's public type stable across those versions.
    refreshing = (async (): Promise<SessionRefreshResult> => await navigator.locks.request("apexkadi-session-refresh", async () => {
      try {
        // Another request or tab may already have installed fresh HttpOnly cookies.
        const current = await fetch("/api/auth/me", { cache: "no-store", credentials: "same-origin" });
        if (current.ok) return "authenticated" as const;
        if (current.status !== 401) return "unavailable" as const;
        const response = await fetch("/api/auth/refresh", {
          method: "POST", credentials: "same-origin", cache: "no-store",
          headers: { "Content-Type": "application/json" }, body: "{}",
        });
        if (response.ok) return "authenticated" as const;
        return response.status === 401 ? "unauthenticated" as const : "unavailable" as const;
      } catch { return "unavailable" as const; }
    }))().finally(() => { refreshing = null; });
  }
  return refreshing;
}

/** Replay only a request explicitly rejected before authentication succeeded. */
export async function authenticatedFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const response = await fetch(path, options);
  if (response.status !== 401 || typeof window === "undefined" || options.credentials === "omit") return response;
  const url = new URL(path, window.location.href);
  if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/")) return response;
  const session = await ensureAuthenticatedSession();
  if (session === "unauthenticated") return response;
  if (session === "unavailable") {
    return Response.json({
      detail: "Session verification is temporarily unavailable. Please try again.",
      auth_refresh_failed: true,
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  // Requests in this app use reusable JSON strings. Never rotate or retry again.
  return fetch(path, options);
}
