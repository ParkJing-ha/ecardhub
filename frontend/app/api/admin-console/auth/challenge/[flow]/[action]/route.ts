import { NextResponse } from "next/server";
import { djangoFetch } from "@/lib/django-api";
import {
  clearAdminAuthCookies,
  getPendingAdminAuth,
  setAdminAuthCookies,
  setPendingAdminAuth,
} from "@/lib/auth-cookies";
import { isSameOriginJson } from "@/lib/auth-request";

type Context = { params: Promise<{ flow: string; action: string }> };
const reply = (data: unknown, status = 200, retryAfter?: string | null) => {
  const headers = new Headers({ "Cache-Control": "no-store, max-age=0" });
  if (retryAfter) headers.set("Retry-After", retryAfter);
  return NextResponse.json(data, { status, headers });
};

export async function GET(_request: Request, context: Context) {
  const { flow, action } = await context.params;
  if (!['login', 'security-setup'].includes(flow) || action !== "status") return reply({ detail: "Not found." }, 404);
  const pending = await getPendingAdminAuth();
  if (!pending || pending.flow !== flow) return reply({ detail: "Your administrator verification request has expired. Sign in again.", restart_required: true }, 400);
  try {
    const response = await djangoFetch(`/api/admin-console/auth/challenge/${flow}/status/`, {
      method: "POST", body: JSON.stringify({ request_id: pending.requestId }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 400) await clearAdminAuthCookies();
      return reply(data, response.status, response.headers.get("retry-after"));
    }
    return reply({ flow, masked_email: data.masked_email, expires_in: data.expires_in, resend_after: data.resend_after });
  } catch {
    return reply({ detail: "Verification status is temporarily unavailable." }, 503);
  }
}

export async function POST(request: Request, context: Context) {
  if (!isSameOriginJson(request)) return reply({ detail: "Invalid request origin or content type." }, 403);
  const { flow, action } = await context.params;
  if (!['login', 'security-setup'].includes(flow) || !["verify", "resend", "cancel"].includes(action)) return reply({ detail: "Not found." }, 404);
  let body: { code?: unknown };
  try { body = await request.json(); } catch { return reply({ detail: "Invalid request." }, 400); }
  const pending = await getPendingAdminAuth();
  if (!pending || pending.flow !== flow) return reply({ detail: "Your administrator verification request has expired. Sign in again.", restart_required: true }, 400);

  try {
    const response = await djangoFetch(`/api/admin-console/auth/challenge/${flow}/${action}/`, {
      method: "POST",
      body: JSON.stringify({ request_id: pending.requestId, code: String(body.code ?? "") }),
    });
    const data = await response.json().catch(() => ({}));
    const retryAfter = response.headers.get("retry-after");
    if (!response.ok) {
      if (data.restart_required === true) await clearAdminAuthCookies();
      return reply(data, response.status, retryAfter);
    }

    if (action === "cancel") {
      await clearAdminAuthCookies();
      return reply({ message: "Verification cancelled." }, response.status, retryAfter);
    }
    if (action === "resend") {
      if (typeof data.request_id !== "string") return reply({ detail: "Unable to request another code." }, 502);
      await setPendingAdminAuth(data.request_id, flow as "login" | "security-setup", Number(data.expires_in ?? 600));
      return reply({ message: data.message, masked_email: data.masked_email,
        expires_in: data.expires_in, resend_after: data.resend_after }, response.status, retryAfter);
    }
    if (flow === "security-setup" && data.security_setup_complete === true) {
      await clearAdminAuthCookies();
      return reply({ security_setup_complete: true, message: data.message }, response.status, retryAfter);
    }
    if (flow === "login" && typeof data.access === "string" && typeof data.refresh === "string"
      && data.user?.role === "super_admin" && data.user?.two_factor_enabled === true) {
      await setAdminAuthCookies(data.access, data.refresh);
      return reply({ authenticated: true }, response.status, retryAfter);
    }
    await clearAdminAuthCookies();
    return reply({ detail: "Administrator authentication could not be completed." }, 502);
  } catch {
    return reply({ detail: "Verification is temporarily unavailable. Please try again." }, 503);
  }
}
