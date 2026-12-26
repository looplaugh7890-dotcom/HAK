import { hashPassword } from "@/lib/passwords";
import { User } from "@/models/User";
import { connectDB, isDatabaseConfigured } from "@/lib/mongodb";
import type { RegisterInput } from "@/lib/validation/auth";

/**
 * Account registration (Phase 5, D12).
 *
 * Passwords are stored as Argon2id digests; the plaintext never leaves this
 * call chain. Uniqueness for `email` is enforced by the existing unique
 * index. `username` is checked in application code instead of by index
 * because the `users` collection is shared with other projects in the same
 * cluster — a unique index build could fail on their rows, and their data is
 * none of our business. (The residual race window is documented in
 * docs/ROADMAP.md alongside the other honest gaps.)
 */

export type RegisterResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | "DatabaseUnavailable"
        | "EmailExists"
        | "UsernameExists"
        | "RegistrationFailed";
    };

function isDuplicateKey(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}

export async function registerAccount(
  input: RegisterInput,
): Promise<RegisterResult> {
  if (!isDatabaseConfigured()) {
    return { ok: false, code: "DatabaseUnavailable" };
  }
  try {
    await connectDB();
    const [emailTaken, usernameTaken] = await Promise.all([
      User.exists({ email: input.email }),
      User.exists({ username: input.username }),
    ]);
    if (emailTaken) return { ok: false, code: "EmailExists" };
    if (usernameTaken) return { ok: false, code: "UsernameExists" };

    const passwordHash = await hashPassword(input.password);
    await User.create({
      username: input.username,
      email: input.email,
      passwordHash,
      chessverse: true,
    });
    return { ok: true };
  } catch (error) {
    // Unique-index race on `email` between the exists() check and create().
    if (isDuplicateKey(error)) return { ok: false, code: "EmailExists" };
    console.error("[accounts] registration failed", error);
    return { ok: false, code: "RegistrationFailed" };
  }
}
