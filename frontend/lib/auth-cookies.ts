import { cookies } from "next/headers";

export const ACCESS_TOKEN_COOKIE = "apexecard_access";
export const REFRESH_TOKEN_COOKIE = "apexecard_refresh";
const PENDING_LOGIN_COOKIE = "apexecard_pending_login";
const PENDING_REGISTRATION_COOKIE = "apexecard_pending_registration";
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
