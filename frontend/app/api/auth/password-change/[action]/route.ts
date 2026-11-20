import { NextResponse } from "next/server";
import { authenticatedDjangoFetch } from "../../../../../lib/authenticated-django-api";
import { clearAuthCookies } from "../../../../../lib/auth-cookies";

export async function POST(request: Request, context: { params: Promise<{ action: string }> }) {
  const { action } = await context.params;
  if (action !== "request" && action !== "confirm") return NextResponse.json({ detail: "Not found." }, { status: 404 });
  // Password changes use cookie authentication here: require same-origin JSON requests.
  const origin = request.headers.get("origin");
  let sameHost = false;
  try {
    const parsed = new URL(origin || "");
    sameHost = ["http:", "https:"].includes(parsed.protocol) && parsed.host === request.headers.get("host");
  } catch { /* Reject missing or malformed origins. */ }
  if (!sameHost) return NextResponse.json({ detail: "Invalid request origin." }, { status: 403 });
  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ detail: "Invalid request." }, { status: 400 }); }
  try {
    const response = await authenticatedDjangoFetch(`/api/auth/password-change/${action}/`, { method: "POST", body: JSON.stringify(body) });
    if (!response) return NextResponse.json({ detail: "Sign in to change your password." }, { status: 401 });
    const data = await response.json();
    if (response.ok && action === "confirm") await clearAuthCookies();
    return NextResponse.json(data, { status: response.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ detail: "Unable to change password. Please try again." }, { status: 503 });
  }
}
