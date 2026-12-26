import { NextResponse, type NextRequest } from "next/server";
import { handlers } from "@/lib/auth";
import { connectDB, isDatabaseConfigured } from "@/lib/mongodb";

/**
 * Auth.js route handlers (`/api/auth/*`, Phase 5 / D12).
 *
 * Every request connects MongoDB first: the MongoDB adapter runs native-driver
 * queries, and unlike mongoose ODM operations those are not buffered — an
 * OAuth callback hitting a never-connected client would fail opaquely.
 * Missing or unreachable database becomes an explicit 503, matching the rest
 * of the API's honesty rules.
 */
function withDatabase(
  handler: (request: NextRequest) => Promise<Response>,
): (request: NextRequest) => Promise<Response> {
  return async (request: NextRequest): Promise<Response> => {
    if (!isDatabaseConfigured()) {
      return NextResponse.json(
        {
          error:
            "MONGODB_URI is not set, so sign-in is unavailable. Add it to .env.local.",
        },
        { status: 503 },
      );
    }
    try {
      await connectDB();
    } catch (error) {
      console.error("[api/auth] database unavailable", error);
      return NextResponse.json(
        {
          error:
            "The database is unreachable, so sign-in is unavailable right now.",
        },
        { status: 503 },
      );
    }
    return handler(request);
  };
}

export const GET = withDatabase(handlers.GET);
export const POST = withDatabase(handlers.POST);
