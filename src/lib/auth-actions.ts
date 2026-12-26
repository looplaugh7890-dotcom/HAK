"use server";

import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { googleEnabled, signIn, signOut } from "@/lib/auth";
import { registerAccount } from "@/lib/api/accounts";
import { registerSchema, safeCallbackUrl } from "@/lib/validation/auth";

/**
 * Server actions for accounts (Phase 5, D12).
 *
 * Every failure path redirects back to `/signin` with an `error` code that
 * the page maps to an honest message — no silent failures, no swallowed
 * errors. `redirect()` throws NEXT_REDIRECT, which must pass through every
 * catch block untouched, so catches only ever handle `AuthError`.
 */

/** Build a /signin error URL (URLSearchParams performs the encoding). */
function errorUrl(code: string, callbackUrl: string, detail?: string): string {
  const params = new URLSearchParams({ error: code, callbackUrl });
  if (detail) params.set("detail", detail);
  return `/signin?${params.toString()}`;
}

/** Email + password sign-in. */
export async function signInAction(formData: FormData): Promise<void> {
  const callbackUrl = safeCallbackUrl(formData.get("callbackUrl"));
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  if (!email || !password) {
    redirect(errorUrl("InvalidInput", callbackUrl, "Enter your email and password."));
  }

  try {
    // On success this throws NEXT_REDIRECT to callbackUrl; on failure Auth.js
    // either throws AuthError or redirects to /signin?error=… — both land on
    // the sign-in page with a mapped message.
    await signIn("credentials", {
      email,
      password,
      redirectTo: callbackUrl,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      redirect(errorUrl(error.type, callbackUrl));
    }
    throw error;
  }
}

/** Create an account, then sign in with the same credentials path. */
export async function registerAction(formData: FormData): Promise<void> {
  const callbackUrl = safeCallbackUrl(formData.get("callbackUrl"));
  const parsed = registerSchema.safeParse({
    username: formData.get("username"),
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    redirect(
      errorUrl(
        "InvalidInput",
        callbackUrl,
        first ? first.message : "Check the form and try again.",
      ),
    );
  }

  const result = await registerAccount(parsed.data);
  if (!result.ok) {
    redirect(errorUrl(result.code, callbackUrl));
  }

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: callbackUrl,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      redirect(errorUrl(error.type, callbackUrl));
    }
    throw error;
  }
}

/** Google OAuth — guarded so the action fails honestly if it is not configured. */
export async function googleSignInAction(formData: FormData): Promise<void> {
  const callbackUrl = safeCallbackUrl(formData.get("callbackUrl"));
  if (!googleEnabled) {
    redirect(errorUrl("GoogleDisabled", callbackUrl));
  }
  try {
    await signIn("google", { redirectTo: callbackUrl });
  } catch (error) {
    if (error instanceof AuthError) {
      redirect(errorUrl(error.type, callbackUrl));
    }
    throw error;
  }
}

/** Sign out and return to the home page. */
export async function signOutAction(): Promise<void> {
  await signOut({ redirectTo: "/" });
}
