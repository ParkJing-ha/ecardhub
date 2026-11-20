import { NextResponse } from "next/server";
import { djangoFetch } from "@/lib/django-api";
import { authenticatedDjangoFetch } from "@/lib/authenticated-django-api";
import { clearAuthCookies, clearPendingLogin, getPendingLogin, setAuthCookies, setPendingLogin } from "@/lib/auth-cookies";
import { isSameOriginJson } from "@/lib/auth-request";

export async function GET(_request: Request, context: { params: Promise<{ segments: string[] }> }) {
  const action = (await context.params).segments.join("/");
  if (action !== "login/status") return NextResponse.json({ detail: "Not found." }, { status: 404 });
  const headers = { "Cache-Control": "no-store" };
  const requestId = await getPendingLogin();
  if (!requestId) return NextResponse.json({ requires_two_factor: false }, { headers });
  try {
    const response = await djangoFetch("/api/auth/two-factor/login/status/", {
      method: "POST", body: JSON.stringify({ request_id: requestId }),
    });
    if (!response.ok) {
      if (response.status === 400) await clearPendingLogin();
      return NextResponse.json({ requires_two_factor: false }, { headers });
    }
    const data = await response.json();
    return NextResponse.json({ requires_two_factor: true, masked_email: data.masked_email,
      resend_after: data.resend_after, expires_in: data.expires_in }, { headers });
  } catch { return NextResponse.json({ requires_two_factor: false }, { headers }); }
}

export async function POST(request: Request, context: { params: Promise<{ segments: string[] }> }) {
  if (!isSameOriginJson(request)) return NextResponse.json({ detail: "Invalid request origin or content type." }, { status: 403 });
  const action = (await context.params).segments.join("/");
  if (!["login/verify", "login/resend", "login/cancel", "request", "confirm"].includes(action)) {
    return NextResponse.json({ detail: "Not found." }, { status: 404 });
  }
  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ detail: "Invalid request." }, { status: 400 }); }
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  try {
    if (action.startsWith("login/")) {
      const requestId = await getPendingLogin();
      if (!requestId) return NextResponse.json({ detail: "Your sign-in request has expired. Sign in again.", restart_required: true }, { status: 400, headers });
      let response;
      try {
        response = await djangoFetch(`/api/auth/two-factor/${action}/`, {
          method: "POST", body: JSON.stringify({ request_id: requestId, code: String(body.code ?? "") }),
        });
      } finally {
        if (action === "login/cancel") await clearPendingLogin();
      }
      const data = await response.json();
      const retry = response.headers.get("retry-after");
      if (retry) headers["Retry-After"] = retry;
      if (data.restart_required === true) await clearPendingLogin();
      if (!response.ok) return NextResponse.json(data, { status: response.status, headers });
      if (action === "login/verify") {
        if (typeof data.access !== "string" || typeof data.refresh !== "string") throw new Error("Missing tokens");
        await setAuthCookies(data.access, data.refresh);
        return NextResponse.json({ user: data.user }, { headers });
      }
      if (action === "login/resend") {
        if (typeof data.request_id !== "string") throw new Error("Missing challenge");
        await setPendingLogin(data.request_id, Number(data.expires_in ?? 600));
      }
      return NextResponse.json({ message: data.message, masked_email: data.masked_email,
        resend_after: data.resend_after, expires_in: data.expires_in }, { status: response.status, headers });
    }
    const response = await authenticatedDjangoFetch(`/api/auth/two-factor/${action}/`, {
      method: "POST", body: JSON.stringify(body),
    });
    if (!response) return NextResponse.json({ detail: "Sign in to manage two-step verification." }, { status: 401, headers });
    const data = await response.json();
    const retry = response.headers.get("retry-after");
    if (retry) headers["Retry-After"] = retry;
    if (response.ok && action === "confirm") await clearAuthCookies();
    return NextResponse.json(data, { status: response.status, headers });
  } catch {
    return NextResponse.json({ detail: "Verification is temporarily unavailable. Please try again." }, { status: 503, headers });
  }
}
