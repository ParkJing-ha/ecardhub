import { NextResponse } from "next/server";
import { djangoFetch } from "@/lib/django-api";
import { setPendingRegistration } from "@/lib/auth-cookies";
import { isSameOriginJson } from "@/lib/auth-request";
import { registrationMetadata } from "@/lib/registration-verification";

export async function POST(request: Request) {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (!isSameOriginJson(request)) return NextResponse.json({ detail: "Invalid request origin or content type." }, { status: 403, headers });
  let body;
  try { body = await request.json(); }
  catch { return NextResponse.json({ detail: "Invalid request." }, { status: 400, headers }); }
  try {
    const response = await djangoFetch("/api/auth/register/", {
      method: "POST",
      body: JSON.stringify({
        full_name: String(body.name ?? ""),
        email: String(body.email ?? ""),
        phone_number: String(body.phone ?? ""),
        password: String(body.password ?? ""),
        confirm_password: String(body.confirm ?? ""),
      }),
    });

    const data = await response.json();
    const retry = response.headers.get("retry-after");
    if (retry) headers["Retry-After"] = retry;

    if (!response.ok) {
      return NextResponse.json(data ?? { error: "Registration failed." }, {
        status: response.status,
        headers,
      });
    }

    if (data.requires_verification !== true || typeof data.request_id !== "string") throw new Error("Missing registration challenge");
    await setPendingRegistration(data.request_id, Number(data.expires_in ?? 600));
    return NextResponse.json(registrationMetadata(data), { status: 202, headers });
  } catch {
    return NextResponse.json(
      {
        error: "Unable to connect to authentication server.",
      },
      {
        status: 503,
        headers,
      },
    );
  }
}
