import { NextResponse } from "next/server";
import { djangoFetch } from "@/lib/django-api";
import { clearAdminAuthCookies, setPendingAdminAuth } from "@/lib/auth-cookies";
import { isSameOriginJson } from "@/lib/auth-request";

const reply = (data: unknown, status = 200, headers?: HeadersInit) => NextResponse.json(data, {
  status,
  headers: { "Cache-Control": "no-store, max-age=0", ...Object.fromEntries(new Headers(headers).entries()) },
});

export async function POST(request: Request) {
  if (!isSameOriginJson(request)) return reply({ detail: "Invalid request origin or content type." }, 403);
  let body: { email?: unknown; password?: unknown };
  try { body = await request.json(); } catch { return reply({ detail: "Invalid request." }, 400); }

  try {
    const response = await djangoFetch("/api/admin-console/auth/login/", {
      method: "POST",
      body: JSON.stringify({ email: String(body.email ?? ""), password: String(body.password ?? "") }),
    });
    const data = await response.json().catch(() => ({}));
    const headers = response.headers.get("retry-after") ? { "Retry-After": response.headers.get("retry-after")! } : undefined;
    if (!response.ok) return reply(data, response.status, headers);

    if (typeof data.request_id === "string" && data.requires_security_setup === true) {
      await clearAdminAuthCookies();
      await setPendingAdminAuth(data.request_id, "security-setup", Number(data.expires_in ?? 600));
      return reply({ requires_security_setup: true, masked_email: data.masked_email,
        expires_in: data.expires_in, resend_after: data.resend_after }, response.status, headers);
    }
    if (typeof data.request_id === "string" && data.requires_two_factor === true) {
      await clearAdminAuthCookies();
      await setPendingAdminAuth(data.request_id, "login", Number(data.expires_in ?? 600));
      return reply({ requires_two_factor: true, masked_email: data.masked_email,
        expires_in: data.expires_in, resend_after: data.resend_after }, response.status, headers);
    }

    return reply({ detail: "Administrator authentication could not be completed." }, 502);
  } catch {
    return reply({ detail: "Administrator sign-in is temporarily unavailable. Please try again." }, 503);
  }
}
