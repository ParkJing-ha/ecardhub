import { NextResponse } from "next/server";
import { authenticatedDjangoFetch } from "../../../../../../../lib/authenticated-django-api";

interface RouteContext {
  params: Promise<{ eventId: string; guestId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { eventId, guestId } = await context.params;
    const body = await request.json();
    const response = await authenticatedDjangoFetch(
      `/api/events/${eventId}/guests/${guestId}/rsvp/`,
      { method: "PATCH", body: JSON.stringify(body) },
    );

    if (!response) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    return NextResponse.json(await response.json(), { status: response.status });
  } catch {
    return NextResponse.json(
      { error: "Unable to connect to guests server." },
      { status: 503 },
    );
  }
}
