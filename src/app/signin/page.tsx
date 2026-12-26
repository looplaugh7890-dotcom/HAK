import type { Metadata } from "next";
import { googleEnabled } from "@/lib/auth";
import { safeCallbackUrl } from "@/lib/validation/auth";
import { SignInForm } from "@/components/auth/SignInForm";

export const metadata: Metadata = { title: "Sign in" };

/**
 * Maps Auth.js error codes (`error=` query param) and ChessVerse's own
 * action codes to honest messages. Unknown codes are shown verbatim rather
 * than hidden — a user deserves to know what actually failed.
 */
const ERROR_MESSAGES: Record<string, string> = {
  CredentialsSignin: "That email and password combination is not correct.",
  InvalidInput: "Check the form and try again.",
  EmailExists:
    "An account with that email address already exists — switch to the Sign in tab.",
  UsernameExists: "That username is taken — choose another one.",
  RegistrationFailed:
    "Your account could not be created. Nothing was written — try again.",
  DatabaseUnavailable:
    "The database is not configured, so accounts are unavailable. Set MONGODB_URI in .env.local.",
  GoogleDisabled: "Google sign-in is not configured on this deployment.",
  AccessDenied: "The sign-in provider denied access.",
  AccountNotLinked:
    "That email already belongs to a different sign-in method — sign in the way you originally did.",
  OAuthAccountNotLinked:
    "That email already belongs to a different sign-in method — sign in the way you originally did.",
  Configuration:
    "Authentication is misconfigured — check AUTH_SECRET in .env.local.",
  MissingSecret:
    "Authentication is misconfigured — check AUTH_SECRET in .env.local.",
  UntrustedHost:
    "Authentication rejected this request's host — check AUTH_URL in .env.local.",
  Verification: "That sign-in session has expired — try again.",
  OAuthSignInError: "Could not reach the sign-in provider — try again.",
  default: "Sign-in failed — try again.",
};

interface SignInPageProps {
  searchParams: Promise<{
    error?: string;
    detail?: string;
    callbackUrl?: string;
  }>;
}

export default async function SignInPage({ searchParams }: SignInPageProps) {
  const params = await searchParams;
  const code = params.error;
  const message = code
    ? (ERROR_MESSAGES[code] ?? `Sign-in failed (${code}).`)
    : null;
  const detail = params.detail ?? null;
  const callbackUrl = safeCallbackUrl(params.callbackUrl);

  return (
    <div className="flex min-h-[calc(100vh-3.5rem)] items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <header className="mb-6 text-center">
          <h1 className="text-xl font-semibold tracking-tight">
            HAK <span className="font-medium text-muted-foreground">— Horse and King</span>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Sign in to keep your games, analyses and settings on every device.
          </p>
        </header>
        <SignInForm
          callbackUrl={callbackUrl}
          message={message}
          detail={detail}
          googleEnabled={googleEnabled}
        />
      </div>
    </div>
  );
}
