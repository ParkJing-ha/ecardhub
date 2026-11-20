import { NextResponse } from "next/server";
import sharp from "sharp";
import { authenticatedDjangoFetch } from "../../../../../../lib/authenticated-django-api";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ eventId: string; invitationId: string }> }) {
  try {
    const { eventId, invitationId } = await context.params;
    if (!/^\d+$/.test(eventId) || !/^\d+$/.test(invitationId)) {
      return NextResponse.json({ error: "Invalid card ID." }, { status: 400 });
    }
    const response = await authenticatedDjangoFetch(`/api/events/${eventId}/invitations/${invitationId}/`, {
      method: "GET",
    });
    if (!response) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    const data = await response.json();
    if (response.ok && new URL(request.url).searchParams.get("download") === "1") {
      if (typeof data.card_svg !== "string" || !data.card_svg.trim()) {
        return NextResponse.json({ error: "The saved card is unavailable." }, { status: 404 });
      }
      const filename = String(data.invitation_code || `invitation-${invitationId}`).replace(/[^a-zA-Z0-9_-]/g, "_");
      const png = await sharp(Buffer.from(data.card_svg))
        .resize(600, 800, { fit: "contain", background: "#ffffff" })
        .png()
        .toBuffer();
      const body = new Uint8Array(png);
      return new Response(body, {
        headers: {
          "Content-Type": "image/png",
          "Content-Disposition": `attachment; filename="${filename}.png"`,
          "Content-Length": String(body.byteLength),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    return NextResponse.json(data, { status: response.status });
  } catch {
    return NextResponse.json({ error: "Unable to load this card. Please try again." }, { status: 503 });
  }
}
