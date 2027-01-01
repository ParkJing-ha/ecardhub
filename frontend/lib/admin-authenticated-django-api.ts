import {
  clearAdminAuthCookies,
  getAdminAccessToken,
  getAdminRefreshToken,
  setAdminAuthCookies,
} from "./auth-cookies";
import { djangoFetch } from "./django-api";

async function refreshAdminAccessToken() {
  const refresh = await getAdminRefreshToken();
  if (!refresh) return null;

  const response = await djangoFetch("/api/token/refresh/", {
    method: "POST",
    body: JSON.stringify({ refresh }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || typeof data?.access !== "string") {
    await clearAdminAuthCookies();
    return null;
  }

  await setAdminAuthCookies(data.access, typeof data.refresh === "string" ? data.refresh : refresh);
  return String(data.access);
}

export async function getOrRefreshAdminAccessToken() {
  return (await getAdminAccessToken()) ?? refreshAdminAccessToken();
}

export async function adminAuthenticatedDjangoFetch(path: string, options: RequestInit = {}) {
  const accessToken = await getOrRefreshAdminAccessToken();
  if (!accessToken) return null;

  const request = (token: string) => djangoFetch(path, {
    ...options,
    headers: { ...(options.headers ?? {}), Authorization: `Bearer ${token}` },
  });
  const response = await request(accessToken);
  if (response.status !== 401) return response;

  const refreshedAccessToken = await refreshAdminAccessToken();
  return refreshedAccessToken ? request(refreshedAccessToken) : response;
}
