import { cookies } from "next/headers";

export const ACCESS_TOKEN_COOKIE = "apexecard_access";
export const REFRESH_TOKEN_COOKIE = "apexecard_refresh";
export const ADMIN_ACCESS_TOKEN_COOKIE = "apexecard_admin_access";
export const ADMIN_REFRESH_TOKEN_COOKIE = "apexecard_admin_refresh";
const PENDING_LOGIN_COOKIE = "apexecard_pending_login";
const PENDING_REGISTRATION_COOKIE = "apexecard_pending_registration";
const PENDING_ADMIN_AUTH_COOKIE = "apexecard_pending_admin_auth";
const pendingOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/api/auth/two-factor",
};

export async function setPendingLogin(requestId: string, expiresIn: number) {
  const store = await cookies();
  store.set(PENDING_LOGIN_COOKIE, requestId, { ...pendingOptions, maxAge: Math.min(600, Math.max(1, expiresIn)) });
}

export async function getPendingLogin() {
  return (await cookies()).get(PENDING_LOGIN_COOKIE)?.value;
}

export async function clearPendingLogin() {
  (await cookies()).set(PENDING_LOGIN_COOKIE, "", { ...pendingOptions, maxAge: 0 });
}

const registrationOptions = { ...pendingOptions, path: "/api/auth/register" };

export async function setPendingRegistration(requestId: string, expiresIn: number) {
  (await cookies()).set(PENDING_REGISTRATION_COOKIE, requestId, {
    ...registrationOptions, maxAge: Math.min(600, Math.max(1, expiresIn)),
  });
}

export async function getPendingRegistration() {
  return (await cookies()).get(PENDING_REGISTRATION_COOKIE)?.value;
}

export async function clearPendingRegistration() {
  (await cookies()).set(PENDING_REGISTRATION_COOKIE, "", { ...registrationOptions, maxAge: 0 });
}

export async function setPendingAdminAuth(requestId: string, flow: "login" | "security-setup", expiresIn: number) {
  (await cookies()).set(PENDING_ADMIN_AUTH_COOKIE, `${flow}:${requestId}`, {
    ...baseCookieOptions,
    maxAge: Math.min(600, Math.max(1, expiresIn)),
  });
}

export async function getPendingAdminAuth() {
  const value = (await cookies()).get(PENDING_ADMIN_AUTH_COOKIE)?.value ?? "";
  const match = /^(login|security-setup):([0-9a-f-]{36})$/i.exec(value);
  return match ? { flow: match[1] as "login" | "security-setup", requestId: match[2] } : null;
}

export async function clearPendingAdminAuth() {
  (await cookies()).set(PENDING_ADMIN_AUTH_COOKIE, "", { ...baseCookieOptions, maxAge: 0 });
}

const baseCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

export async function setAuthCookies(
  access: string,
  refresh: string,
) {
  const cookieStore = await cookies();

  cookieStore.set(ACCESS_TOKEN_COOKIE, access, {
    ...baseCookieOptions,
    maxAge: 60 * 15,
  });

  cookieStore.set(REFRESH_TOKEN_COOKIE, refresh, {
    ...baseCookieOptions,
    maxAge: 60 * 60 * 24 * 7,
  });
  await clearPendingLogin();
  await clearPendingRegistration();
}

export async function clearAuthCookies() {
  await clearPendingLogin();
  await clearPendingRegistration();
  const cookieStore = await cookies();

  cookieStore.set(ACCESS_TOKEN_COOKIE, "", {
    ...baseCookieOptions,
    maxAge: 0,
  });

  cookieStore.set(REFRESH_TOKEN_COOKIE, "", {
    ...baseCookieOptions,
    maxAge: 0,
  });
}

export async function getAccessToken() {
  const cookieStore = await cookies();

  return cookieStore.get(ACCESS_TOKEN_COOKIE)?.value;
}

export async function getRefreshToken() {
  const cookieStore = await cookies();

  return cookieStore.get(REFRESH_TOKEN_COOKIE)?.value;
}

export async function setAdminAuthCookies(access: string, refresh: string) {
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_ACCESS_TOKEN_COOKIE, access, { ...baseCookieOptions, maxAge: 60 * 15 });
  cookieStore.set(ADMIN_REFRESH_TOKEN_COOKIE, refresh, { ...baseCookieOptions, maxAge: 60 * 60 * 24 * 7 });
  await clearPendingAdminAuth();
}

export async function clearAdminAuthCookies() {
  await clearPendingAdminAuth();
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_ACCESS_TOKEN_COOKIE, "", { ...baseCookieOptions, maxAge: 0 });
  cookieStore.set(ADMIN_REFRESH_TOKEN_COOKIE, "", { ...baseCookieOptions, maxAge: 0 });
}

export async function getAdminAccessToken() {
  return (await cookies()).get(ADMIN_ACCESS_TOKEN_COOKIE)?.value;
}

export async function getAdminRefreshToken() {
  return (await cookies()).get(ADMIN_REFRESH_TOKEN_COOKIE)?.value;
}
