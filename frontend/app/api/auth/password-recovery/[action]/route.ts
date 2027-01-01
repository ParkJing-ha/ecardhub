import { NextResponse } from "next/server";
import { djangoFetch } from "../../../../../lib/django-api";
import { clearAuthCookies } from "../../../../../lib/auth-cookies";
import { clearAdminAuthCookies } from "../../../../../lib/auth-cookies";
import { isSameOriginJson } from "../../../../../lib/auth-request";

export async function POST(request: Request, context: { params: Promise<{ action: string }> }) {
  if (!isSameOriginJson(request)) {
    return NextResponse.json({ detail: "Invalid request origin or content type." }, { status: 403 });
  }
  const { action } = await context.params;
  if (action !== "request" && action !== "confirm") {
    return NextResponse.json({ detail: "Not found." }, { status: 404 });
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ detail: "Invalid request." }, { status: 400 });
  }
  try {
    const response = await djangoFetch(`/api/auth/password-recovery/${action}/`, {
      method: "POST", body: JSON.stringify(body),
    });
    const data = await response.json();
    if (response.ok && action === "confirm") {
      await clearAuthCookies();
      await clearAdminAuthCookies();
    }
    return NextResponse.json(data, { status: response.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ detail: "Password recovery is temporarily unavailable. Please try again." }, { status: 503 });
  }
}
