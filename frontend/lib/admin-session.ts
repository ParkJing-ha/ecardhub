import { getAdminAccessToken, getAdminRefreshToken } from "./auth-cookies";
import { djangoFetch } from "./django-api";
import type { PublicUser } from "../utils/types";

export type AdminSessionLookup =
  | { kind: "authenticated"; user: PublicUser }
  | { kind: "refresh-required" }
  | { kind: "unauthenticated" }
  | { kind: "denied" }
  | { kind: "unavailable" };

export async function getAdminCurrentUser(): Promise<AdminSessionLookup> {
  const [accessToken, refreshToken] = await Promise.all([
    getAdminAccessToken(),
    getAdminRefreshToken(),
  ]);

  if (!accessToken) {
    return refreshToken ? { kind: "refresh-required" } : { kind: "unauthenticated" };
  }

  try {
    const response = await djangoFetch("/api/admin-console/auth/session/", {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (response.ok) {
      const data = await response.json();
      return {
        kind: "authenticated",
        user: {
          id: Number(data.id),
          full_name: String(data.full_name ?? ""),
          email: String(data.email ?? ""),
          phone_number: String(data.phone_number ?? ""),
          role: data.role ?? "event_host",
          two_factor_enabled: data.two_factor_enabled === true,
        },
      };
    }
    if (response.status === 401 && refreshToken) return { kind: "refresh-required" };
    if (response.status === 401) return { kind: "unauthenticated" };
    if (response.status === 403) return { kind: "denied" };
    return { kind: "unavailable" };
  } catch {
    return { kind: "unavailable" };
  }
}
