import { NextResponse } from "next/server";
import { djangoFetch } from "@/lib/django-api";
import { clearPendingRegistration, getPendingRegistration } from "@/lib/auth-cookies";
import { isSameOriginJson } from "@/lib/auth-request";
import { registrationMetadata } from "@/lib/registration-verification";

const headers = { "Cache-Control": "no-store" };
type Context = { params: Promise<{ action: string }> };

export async function GET(_request: Request, context: Context) {
  if ((await context.params).action !== "status") return NextResponse.json({ detail: "Not found." }, { status: 404, headers });
  const requestId = await getPendingRegistration();
  if (!requestId) return NextResponse.json({ requires_verification: false }, { headers });
  try {
    const response = await djangoFetch("/api/auth/register/status/", { method: "POST", body: JSON.stringify({ request_id: requestId }) });
    const data = await response.json();
    if (!response.ok) {
      if (data.restart_required === true || response.status === 400) await clearPendingRegistration();
      return NextResponse.json({ requires_verification: false }, { headers });
    }
    return NextResponse.json(registrationMetadata(data), { headers });
  } catch { return NextResponse.json({ requires_verification: false }, { headers }); }
}

export async function POST(request: Request, context: Context) {
  if (!isSameOriginJson(request)) return NextResponse.json({ detail: "Invalid request origin or content type." }, { status: 403, headers });
  const action = (await context.params).action;
  if (!["verify", "resend", "cancel"].includes(action)) return NextResponse.json({ detail: "Not found." }, { status: 404, headers });
  let body;
  try { body = await request.json(); }
  catch { return NextResponse.json({ detail: "Invalid request." }, { status: 400, headers }); }
  const requestId = await getPendingRegistration();
  if (!requestId) return NextResponse.json({ detail: "Your registration request has expired. Start again.", restart_required: true }, { status: 400, headers });
  const responseHeaders: Record<string, string> = { ...headers };
  try {
    let response;
    try {
      response = await djangoFetch(`/api/auth/register/${action}/`, {
        method: "POST", body: JSON.stringify({
          request_id: requestId,
          ...(action !== "cancel" ? { channel: String(body.channel ?? "") } : {}),
          ...(action === "verify" ? { code: String(body.code ?? "") } : {}),
        }),
      });
    } finally { if (action === "cancel") await clearPendingRegistration(); }
    const data = await response.json();
    const retry = response.headers.get("retry-after");
    if (retry) responseHeaders["Retry-After"] = retry;
    if (data.restart_required === true) await clearPendingRegistration();
    if (!response.ok) return NextResponse.json(data, { status: response.status, headers: responseHeaders });
    if (action === "cancel") return NextResponse.json({ message: "Registration cancelled." }, { headers: responseHeaders });
    if (data.registration_complete === true) {
      await clearPendingRegistration();
      return NextResponse.json({ registration_complete: true, message: "Your email and phone number are verified. Sign in to continue." }, { status: 201, headers: responseHeaders });
    }
    return NextResponse.json(registrationMetadata(data), { status: response.status, headers: responseHeaders });
  } catch { return NextResponse.json({ detail: "Verification is temporarily unavailable. Please try again." }, { status: 503, headers: responseHeaders }); }
}
