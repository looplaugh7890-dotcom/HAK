import { hash, verify } from "@node-rs/argon2";

/**
 * Argon2id password hashing (Phase 5).
 *
 * Parameters follow the OWASP Password Storage Cheat Sheet baseline for
 * Argon2id (19 MiB memory, 2 iterations, 1 lane). `algorithm` is omitted on
 * purpose: Argon2id is `@node-rs/argon2`'s default, and the encoded digest
 * records the algorithm it used, so `verify` reads it back from the stored
 * hash (the enum itself is an ambient const enum — erased at runtime and
 * unreachable under `isolatedModules`).
 */
const ARGON2_OPTIONS = {
  memoryCost: 19_456, // KiB
  timeCost: 2,
  parallelism: 1,
} as const;

/**
 * Hash a plaintext password for storage. Never log the input or the digest —
 * only the fact that registration happened.
 */
export async function hashPassword(plaintext: string): Promise<string> {
  return hash(plaintext, ARGON2_OPTIONS);
}

/**
 * Verify a plaintext password against a stored digest.
 * Returns `false` instead of throwing for malformed or foreign digests, so a
 * corrupted row fails the sign-in honestly rather than crashing the route.
 */
export async function verifyPassword(
  stored: string,
  plaintext: string,
): Promise<boolean> {
  try {
    return await verify(stored, plaintext);
  } catch {
    return false;
  }
}
