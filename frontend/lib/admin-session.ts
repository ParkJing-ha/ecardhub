import { adminAuthenticatedDjangoFetch } from "./admin-authenticated-django-api";
import type { PublicUser } from "../utils/types";

export async function getAdminCurrentUser(): Promise<PublicUser | null> {
  try {
    const response = await adminAuthenticatedDjangoFetch("/api/auth/me/", { method: "GET", cache: "no-store" });
    if (!response?.ok) return null;
    const data = await response.json();
    return {
      id: Number(data.id),
      full_name: String(data.full_name ?? ""),
      email: String(data.email ?? ""),
      phone_number: String(data.phone_number ?? ""),
      role: data.role ?? "event_host",
      two_factor_enabled: data.two_factor_enabled === true,
    };
  } catch {
    return null;
  }
}
