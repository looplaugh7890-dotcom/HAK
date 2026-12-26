"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  googleSignInAction,
  registerAction,
  signInAction,
} from "@/lib/auth-actions";

interface SignInFormProps {
  /** Same-site path to return to after a successful sign-in. */
  callbackUrl: string;
  /** Error message mapped from the `error` query param, if any. */
  message: string | null;
  /** Extra field-level detail (e.g. the first Zod issue), if any. */
  detail: string | null;
  /** Whether Google OAuth credentials are configured (honest UI state). */
  googleEnabled: boolean;
}

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full" disabled={pending}>
      {pending ? "Working…" : label}
    </Button>
  );
}

export function SignInForm({
  callbackUrl,
  message,
  detail,
  googleEnabled,
}: SignInFormProps) {
  return (
    <div className="rounded-lg border border-border bg-surface p-5">
      {message && (
        <div
          role="alert"
          className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <p>{message}</p>
          {detail && <p className="mt-1 text-xs opacity-90">{detail}</p>}
        </div>
      )}

      <Tabs defaultValue="signin">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="signin">Sign in</TabsTrigger>
          <TabsTrigger value="register">Create account</TabsTrigger>
        </TabsList>

        <TabsContent value="signin" className="mt-4">
          <form action={signInAction} className="space-y-4">
            <input type="hidden" name="callbackUrl" value={callbackUrl} />
            <div className="space-y-1.5">
              <Label htmlFor="signin-email">Email</Label>
              <Input
                id="signin-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                placeholder="you@example.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="signin-password">Password</Label>
              <Input
                id="signin-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                placeholder="Your password"
              />
            </div>
            <SubmitButton label="Sign in" />
          </form>
        </TabsContent>

        <TabsContent value="register" className="mt-4">
          <form action={registerAction} className="space-y-4">
            <input type="hidden" name="callbackUrl" value={callbackUrl} />
            <div className="space-y-1.5">
              <Label htmlFor="register-username">Username</Label>
              <Input
                id="register-username"
                name="username"
                type="text"
                autoComplete="username"
                required
                minLength={3}
                maxLength={32}
                placeholder="e.g. chessfan42"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="register-email">Email</Label>
              <Input
                id="register-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                placeholder="you@example.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="register-password">Password</Label>
              <Input
                id="register-password"
                name="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={128}
                placeholder="At least 8 characters"
              />
            </div>
            <SubmitButton label="Create account" />
          </form>
        </TabsContent>
      </Tabs>

      <div className="mt-5">
        <div className="relative mb-4">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t border-border" />
          </div>
          <div className="relative flex justify-center text-[11px] uppercase tracking-wide text-muted-foreground">
            <span className="bg-surface px-2">or</span>
          </div>
        </div>
        <form action={googleSignInAction}>
          <input type="hidden" name="callbackUrl" value={callbackUrl} />
          <Button
            type="submit"
            variant="outline"
            className="w-full"
            disabled={!googleEnabled}
          >
            Continue with Google
          </Button>
        </form>
        {!googleEnabled && (
          <p className="mt-2 text-center text-xs text-muted-foreground">
            Google sign-in is not configured on this deployment
            (AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET are unset).
          </p>
        )}
      </div>

      <p className="mt-5 text-xs text-muted-foreground">
        Games you saved before signing in stay on this browser until you sign
        in — they merge into your account automatically. Passwords are stored
        as Argon2id hashes and never in plain text.
      </p>
    </div>
  );
}
