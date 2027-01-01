import { NextRequest, NextResponse } from "next/server";
import { adminAuthenticatedDjangoFetch } from "@/lib/admin-authenticated-django-api";

const RESOURCES = new Set([
  "overview",
  "users",
  "events",
  "templates",
  "invitations",
  "payments",
  "wallets",
  "contributions",
  "analytics",
  "notifications",
  "security",
  "audit-logs",
  "system-health",
]);

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ resource: string }> },
) {
  const { resource } = await context.params;
  if (!RESOURCES.has(resource)) {
    return NextResponse.json({ detail: "Admin resource not found." }, { status: 404 });
  }

  try {
    const query = request.nextUrl.searchParams.toString();
    const response = await adminAuthenticatedDjangoFetch(
      `/api/admin-console/${resource}/${query ? `?${query}` : ""}`,
      { method: "GET", cache: "no-store" },
    );

    if (!response) {
      return NextResponse.json({ detail: "Authentication required." }, { status: 401 });
    }

    const body = await response.json().catch(() => ({ detail: "Invalid response from administration API." }));
    return NextResponse.json(body, {
      status: response.status,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch {
    return NextResponse.json(
      { detail: "Unable to connect to the administration service." },
      { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  }
}
