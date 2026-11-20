import { NextResponse } from "next/server";
import { authenticatedDjangoFetch } from "../../../../lib/authenticated-django-api";

export async function GET() {
  try {
    const response = await authenticatedDjangoFetch("/api/auth/me/", {
      method: "GET",
    });

    if (!response) {
      return NextResponse.json(
        { user: null },
        { status: 401 },
      );
    }

    const data = await response.json();

    return NextResponse.json(data, {
      status: response.status,
    });
  } catch {
    return NextResponse.json(
      {
        error: "Unable to connect to authentication server.",
      },
      {
        status: 503,
      },
    );
  }
}


export async function PATCH(request: Request) {
  const origin = request.headers.get("origin");
  let sameHost = false;
  try {
    const parsed = new URL(origin || "");
    sameHost = ["http:", "https:"].includes(parsed.protocol) && parsed.host === request.headers.get("host");
  } catch { /* Missing/malformed origins are rejected. */ }
  if (!sameHost) return NextResponse.json({ detail: "Invalid request origin." }, { status: 403 });
  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ detail: "Invalid request." }, { status: 400 }); }
  try {
    const response = await authenticatedDjangoFetch("/api/auth/me/", { method: "PATCH", body: JSON.stringify(body) });
    if (!response) return NextResponse.json({ detail: "Sign in to update your profile." }, { status: 401 });
    return NextResponse.json(await response.json(), { status: response.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ detail: "Unable to update your profile. Please try again." }, { status: 503 });
  }
}
