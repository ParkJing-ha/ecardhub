import { NextResponse } from "next/server";
import { clearAdminAuthCookies } from "@/lib/auth-cookies";
import { isSameOriginJson } from "@/lib/auth-request";
import { djangoFetch } from "@/lib/django-api";

type Context = { params: Promise<{ action: string }> };

export async function POST(request: Request, context: Context) {
  if (!isSameOriginJson(request)) {
    return NextResponse.json({ detail: "Invalid request origin or content type." }, { status: 403 });
  }

  const { action } = await context.params;
  if (action !== "request" && action !== "confirm") {
    return NextResponse.json({ detail: "Not found." }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ detail: "Invalid request." }, { status: 400 });
  }

  try {
    const response = await djangoFetch(`/api/admin-console/auth/recovery/${action}/`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok && action === "confirm") await clearAdminAuthCookies();
    return NextResponse.json(data, {
      status: response.status,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch {
    return NextResponse.json({ detail: "Administrator password recovery is temporarily unavailable." }, { status: 503 });
  }
}
