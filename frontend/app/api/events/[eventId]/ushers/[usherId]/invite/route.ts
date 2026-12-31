import { NextResponse } from "next/server";
import { authenticatedDjangoFetch } from "../../../../../../../lib/authenticated-django-api";

type Context = { params: Promise<{ eventId: string; usherId: string }> };

export async function POST(_request: Request, context: Context) {
  try {
    const { eventId, usherId } = await context.params;
    const response = await authenticatedDjangoFetch(`/api/events/${eventId}/ushers/${usherId}/invite/`, { method: "POST" });
    if (!response) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    return NextResponse.json(await response.json(), { status: response.status });
  } catch {
    return NextResponse.json({ error: "Unable to create usher invitation." }, { status: 503 });
  }
}
