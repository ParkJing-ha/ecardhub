import { NextResponse } from "next/server";
import { adminAuthenticatedDjangoFetch } from "@/lib/admin-authenticated-django-api";

function hasSameOrigin(request: Request) {
  try {
    const origin = new URL(request.headers.get("origin") || "");
    return ["http:", "https:"].includes(origin.protocol) && origin.host === request.headers.get("host");
  } catch {
    return false;
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ detail: "Invalid request origin." }, { status: 403 });
  }
  const { userId } = await context.params;
  if (!/^\d+$/.test(userId)) {
    return NextResponse.json({ detail: "Invalid user ID." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ detail: "Invalid request body." }, { status: 400 });
  }

  try {
    const response = await adminAuthenticatedDjangoFetch(`/api/admin-console/users/${userId}/status/`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (!response) return NextResponse.json({ detail: "Authentication required." }, { status: 401 });
    const payload = await response.json().catch(() => ({ detail: "Invalid administration response." }));
    return NextResponse.json(payload, { status: response.status, headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch {
    return NextResponse.json({ detail: "Unable to connect to the administration service." }, { status: 503 });
  }
}
