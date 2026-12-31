import { NextResponse } from "next/server";
import { djangoFetch } from "../../../../../lib/django-api";
import { setAuthCookies } from "../../../../../lib/auth-cookies";
import { isSameOriginJson } from "../../../../../lib/auth-request";

export async function POST(request: Request) {
  if (!isSameOriginJson(request)) return NextResponse.json({ detail: "Invalid request origin or content type." }, { status: 403 });
  try {
    const body = await request.json();
    const response = await djangoFetch("/api/usher/invitations/activate/", {
      method: "POST",
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) return NextResponse.json(data, { status: response.status, headers: { "Cache-Control": "no-store" } });
    if (typeof data.access !== "string" || typeof data.refresh !== "string") return NextResponse.json({ detail: "Activation returned incomplete session tokens." }, { status: 502 });
    await setAuthCookies(data.access, data.refresh);
    return NextResponse.json({ event_id: data.event_id, event_title: data.event_title }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ detail: "Unable to activate usher access." }, { status: 503 });
  }
}
