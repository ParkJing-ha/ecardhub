import { NextResponse } from "next/server";
import {
  clearAdminAuthCookies,
  getAdminRefreshToken,
  setAdminAuthCookies,
} from "@/lib/auth-cookies";
import { isSameOriginJson } from "@/lib/auth-request";
import { djangoFetch } from "@/lib/django-api";

const reply = (data: unknown, status = 200) => NextResponse.json(data, {
  status,
  headers: { "Cache-Control": "no-store, max-age=0" },
});

export async function POST(request: Request) {
  if (!isSameOriginJson(request)) return reply({ detail: "Invalid request origin or content type." }, 403);

  const refresh = await getAdminRefreshToken();
  if (!refresh) {
    await clearAdminAuthCookies();
    return reply({ detail: "Administrator session expired. Sign in again." }, 401);
  }

  try {
    const response = await djangoFetch("/api/token/refresh/", {
      method: "POST",
      body: JSON.stringify({ refresh }),
    });
    const tokens = await response.json().catch(() => null);
    if (!response.ok || typeof tokens?.access !== "string") {
      if (response.status === 400 || response.status === 401) {
        await clearAdminAuthCookies();
        return reply({ detail: "Administrator session expired. Sign in again." }, 401);
      }
      return reply({ detail: "Administrator session could not be renewed right now." }, response.status || 503);
    }

    const rotatedRefresh = typeof tokens.refresh === "string" ? tokens.refresh : refresh;
    // Cookie mutation is supported here because this function runs in a Route Handler.
    await setAdminAuthCookies(tokens.access, rotatedRefresh);

    const session = await djangoFetch("/api/admin-console/auth/session/", {
      method: "GET",
      headers: { Authorization: `Bearer ${tokens.access}` },
    });
    if (session.status === 401 || session.status === 403) {
      await clearAdminAuthCookies();
      return reply({ detail: "This account is not authorized for the Admin Console." }, session.status);
    }
    if (!session.ok) {
      return reply({ detail: "Administrator session could not be verified right now." }, 503);
    }

    return reply({ refreshed: true });
  } catch {
    return reply({ detail: "Administrator session could not be renewed right now." }, 503);
  }
}
