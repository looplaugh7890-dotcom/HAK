import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { auth } from "@/lib/auth";
import { claimAnonymousData } from "@/lib/api/claim";
import { connectDB, isDatabaseConfigured } from "@/lib/mongodb";
import { getAnonymousOwnerId, OWNER_COOKIE } from "@/lib/owner";

/**
 * POST /api/auth/claim — merge pre-sign-in data into the signed-in account
 * (Phase 5, D12).
 *
 * Called once per page load by the app shell after a session appears. Purely
 * idempotent: without an anonymous cookie, or after the cookie id has already
 * been recorded in `User.claimedOwnerIds`, it does nothing. On success the
 * anonymous cookie is cleared so later requests scope straight to the account.
 */
export async function POST(): Promise<NextResponse> {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      {
        error:
          "MONGODB_URI is not set, so saved games cannot be merged into an account yet.",
      },
      { status: 503 },
    );
  }

  const session = await auth();
  const accountId = session?.user?.id;
  if (!accountId) {
    return NextResponse.json(
      { error: "Sign in first — anonymous data merges into an account only." },
      { status: 401 },
    );
  }

  const anonymousId = await getAnonymousOwnerId();
  if (!anonymousId) {
    return NextResponse.json({
      claimed: false,
      reason: "No anonymous owner cookie on this browser.",
    });
  }

  try {
    await connectDB();
    const summary = await claimAnonymousData(accountId, anonymousId);
    // Cookie is stale either way: the data now belongs to the account.
    const jar = await cookies();
    jar.delete(OWNER_COOKIE);
    return NextResponse.json({ claimed: !summary.alreadyClaimed, ...summary });
  } catch (error) {
    console.error("[api/auth/claim] merge failed", error);
    return NextResponse.json(
      {
        error:
          "Your earlier games could not be merged yet — nothing was lost. It will be retried on your next page load.",
      },
      { status: 500 },
    );
  }
}
