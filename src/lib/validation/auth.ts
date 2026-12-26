import { z } from "zod";

/**
 * Sign-in and registration validation (Phase 5, D12).
 *
 * These schemas are the single source of truth for account input: the server
 * actions and the credentials `authorize` callback both parse through them,
 * so the browser's `required` attributes are a courtesy, not the guard.
 */

/** Longest password accepted anywhere — register and sign-in share it. */
export const MAX_PASSWORD_LENGTH = 128;

/** Full registration input, with normalisation (trim/lowercase email). */
export const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters.")
    .max(32, "Username must be 32 characters or fewer.")
    .regex(
      /^[A-Za-z0-9_-]+$/,
      "Use letters, numbers, hyphens or underscores only.",
    ),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254, "Email address must be 254 characters or fewer.")
    .pipe(z.email("Enter a valid email address.")),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(
      MAX_PASSWORD_LENGTH,
      `Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`,
    ),
});

export type RegisterInput = z.infer<typeof registerSchema>;

/**
 * Credentials parsed inside Auth.js's `authorize`. Deliberately no friendly
 * messages: a failed sign-in must not reveal whether the email exists.
 */
export const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().min(1).max(254),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
});

/**
 * Post-sign-in redirect target. Only same-site paths are allowed so the
 * sign-in form can never become an open redirect (`//evil.com`, absolute
 * URLs and backslash variants are rejected).
 */
export function safeCallbackUrl(value: unknown): string {
  if (typeof value !== "string") return "/";
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return "/";
  }
  return value;
}
