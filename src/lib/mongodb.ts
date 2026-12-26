import mongoose from "mongoose";

/**
 * MongoDB connection singleton.
 *
 * Why a global cache: Next.js hot-reloads modules in development, and route
 * handlers may be re-evaluated on every request. Without a cached connection we
 * would open a new connection pool per reload, eventually exhausting the Atlas
 * connection limit.
 */
const MONGODB_URI = process.env.MONGODB_URI;

interface CachedConnection {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

const globalWithMongoose = global as typeof globalThis & {
  __mongooseConnection?: CachedConnection;
};

const cached: CachedConnection =
  globalWithMongoose.__mongooseConnection ?? { conn: null, promise: null };

globalWithMongoose.__mongooseConnection = cached;

/**
 * Connect to MongoDB, reusing an existing connection when one is available.
 *
 * Throws a descriptive error when `MONGODB_URI` is missing so callers can turn
 * it into a user-facing 503 rather than an opaque crash.
 */
export async function connectDB(): Promise<typeof mongoose> {
  if (!MONGODB_URI) {
    throw new Error(
      "MONGODB_URI is not set. Add it to .env.local (see .env.example).",
    );
  }

  if (cached.conn) {
    return cached.conn;
  }

  if (!cached.promise) {
    cached.promise = mongoose.connect(MONGODB_URI, {
      bufferCommands: false,
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 10_000,
      socketTimeoutMS: 45_000,
    });
  }

  try {
    cached.conn = await cached.promise;
  } catch (error) {
    // Allow the next caller to retry instead of caching a permanently failed
    // connection for the lifetime of the process.
    cached.promise = null;
    throw error;
  }

  return cached.conn;
}

/** True when an `MONGODB_URI` is configured. Used for graceful UI fallbacks. */
export function isDatabaseConfigured(): boolean {
  return Boolean(MONGODB_URI);
}
