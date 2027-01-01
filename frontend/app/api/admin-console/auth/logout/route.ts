import { NextResponse } from "next/server";
import { clearAdminAuthCookies, getAdminRefreshToken } from "@/lib/auth-cookies";
import { getOrRefreshAdminAccessToken } from "@/lib/admin-authenticated-django-api";
import { djangoFetch } from "@/lib/django-api";
import { isSameOriginJson } from "@/lib/auth-request";

const reply = (data: unknown, status = 200) => NextResponse.json(data, {
  status, headers: { "Cache-Control": "no-store, max-age=0" },
});

export async function POST(request: Request) {
  if (!isSameOriginJson(request)) return reply({ detail: "Invalid request origin or content type." }, 403);
  const access = await getOrRefreshAdminAccessToken();
  const refresh = await getAdminRefreshToken();
  if (!access) {
    await clearAdminAuthCookies();
    return reply({ message: "Administrator session is already signed out." });
  }

  try {
    const response = await djangoFetch("/api/admin-console/auth/logout/", {
      method: "POST",
      headers: { Authorization: `Bearer ${access}` },
      body: JSON.stringify({ refresh: refresh ?? "" }),
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok || response.status === 401) {
      await clearAdminAuthCookies();
      return reply({ message: "Administrator session revoked." });
    }
    return reply(data, response.status);
  } catch {
    return reply({ detail: "Unable to revoke the administrator session. Check your connection and try again." }, 503);
  }
}
