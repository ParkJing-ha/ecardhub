import { NextResponse } from "next/server";
import { djangoFetch } from "@/lib/django-api";
import { clearAuthCookies, clearPendingLogin, setAuthCookies, setPendingLogin } from "@/lib/auth-cookies";
import { isSameOriginJson } from "@/lib/auth-request";

const reply = (data: unknown, status = 200) => NextResponse.json(data, {
  status, headers: { "Cache-Control": "no-store" },
});

export async function POST(request: Request) {
  if (!isSameOriginJson(request)) return reply({ detail: "Invalid request origin or content type." }, 403);
  let body;
  try { body = await request.json(); } catch { return reply({ detail: "Invalid request." }, 400); }
  try {
    await clearPendingLogin();
    const response = await djangoFetch("/api/auth/login/", {
      method: "POST",
      body: JSON.stringify({ email: String(body.email ?? ""), password: String(body.password ?? "") }),
    });
    const data = await response.json();
    if (!response.ok) {
      const result = reply(data, response.status);
      const retry = response.headers.get("retry-after");
      if (retry) result.headers.set("Retry-After", retry);
      return result;
    }
    if (data.requires_two_factor === true && typeof data.request_id === "string") {
      await clearAuthCookies();
      await setPendingLogin(data.request_id, Number(data.expires_in ?? 600));
      return reply({ requires_two_factor: true, masked_email: data.masked_email,
        message: data.message, resend_after: data.resend_after, expires_in: data.expires_in });
    }
    if (typeof data.access !== "string" || typeof data.refresh !== "string") {
      return reply({ error: "Authentication server returned incomplete tokens." }, 502);
    }
    await setAuthCookies(data.access, data.refresh);
    return reply({ user: data.user });
  } catch {
    return reply({ error: "Unable to connect to authentication server." }, 503);
  }
}
