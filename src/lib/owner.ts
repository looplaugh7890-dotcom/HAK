import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { auth } from "@/lib/auth";

/**
 * Ownership scoping.
 *
 * Two identities can own data (D10 + D12):
 *
 * - **Signed-in account** — the Auth.js session user id. Preferred whenever a
 *   session exists, so every read and write after sign-in is scoped to the
 *   account immediately.
 * - **Anonymous owner** — a random UUID in an httpOnly cookie, minted on the
 *   first write for browsers without an account. `POST /api/auth/claim`
 *   later merges this data into the account (see `src/lib/api/claim.ts`).
 *
 * Reads (`getOwnerId`) never mint a cookie; writes (`ensureOwnerId`) mint one
 * only when there is neither a session nor a cookie. Both are only valid in
 * request scopes (route handlers, server actions, dynamic server components)
 * because they read `cookies()`/`auth()`.
 */
export const OWNER_COOKIE = "chessverse_owner";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 60 * 60 * 24 * 365, // one year
};

/** The anonymous owner cookie for this request, or `null`. Never mints. */
export async function getAnonymousOwnerId(): Promise<string | null> {
  const jar = await cookies();
  const value = jar.get(OWNER_COOKIE)?.value;
  return value && UUID_PATTERN.test(value) ? value : null;
}

/**
 * Owner id for the current request: the signed-in account id when a session
 * exists, otherwise the anonymous cookie (`null` when neither exists).
 */
export async function getOwnerId(): Promise<string | null> {
  const session = await auth();
  if (session?.user?.id) return session.user.id;
  return getAnonymousOwnerId();
}

/**
 * Owner id for the current write, minting the anonymous cookie when there is
 * neither a session nor a cookie. Route handlers and server actions only —
 * that is where Next allows cookies to be written.
 */
export async function ensureOwnerId(): Promise<string> {
  const session = await auth();
  if (session?.user?.id) return session.user.id;

  const jar = await cookies();
  const existing = jar.get(OWNER_COOKIE)?.value;
  if (existing && UUID_PATTERN.test(existing)) return existing;

  const ownerId = randomUUID();
  jar.set(OWNER_COOKIE, ownerId, COOKIE_OPTIONS);
  return ownerId;
}
