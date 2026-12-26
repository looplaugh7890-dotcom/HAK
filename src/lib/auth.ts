import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { MongoDBAdapter } from "@auth/mongodb-adapter";
import type { DefaultSession } from "next-auth";
import { MongoClient } from "mongodb";
import { connectDB } from "@/lib/mongodb";
import { User } from "@/models/User";
import { credentialsSchema } from "@/lib/validation/auth";
import { verifyPassword } from "@/lib/passwords";

/**
 * Auth.js (next-auth v5) configuration — ChessVerse accounts (Phase 5, D12).
 *
 * Architecture decisions documented in docs/DECISIONS.md:
 *
 * - **JWT session strategy for every provider.** The credentials provider
 *   always issues a JWT cookie (verified in `@auth/core`), so a database
 *   session strategy would silently break email/password sign-in. The
 *   standalone socket server verifies the same JWT with `next-auth/jwt`, so
 *   no `sessions` collection is ever read or written.
 *
 * - **MongoDB adapter, lazily constructed on its own client.** The adapter
 *   persists OAuth users/accounts through mongodb@6 (its declared peer
 *   range) on a dedicated low-capacity MongoClient — NOT mongoose's shared
 *   client, because the adapter's ObjectIds come from its own driver copy
 *   and mixing them into mongoose's bson7 stack crashes with "Unsupported
 *   BSON version" (see `getAdapterClient`). Construction is deferred to the
 *   first adapter call so importing this module opens no connection, and
 *   the adapter never closes the client, so the pool lives for the process.
 *
 * - **No automatic account linking.** `allowDangerousEmailAccountLinking`
 *   stays off: signing in with Google for an email that already has a
 *   password account fails with an honest "not linked" error instead of
 *   silently merging identities.
 *
 * - **Google is optional.** The provider is only registered when both env
 *   vars exist, and `googleEnabled` lets the sign-in page state that
 *   honestly rather than showing a button that would fail.
 */

/** True when Google OAuth credentials are configured (read by the sign-in UI). */
export const googleEnabled = Boolean(
  process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET,
);

type MongoAdapterInstance = ReturnType<typeof MongoDBAdapter>;

/**
 * The adapter runs on its **own** MongoClient (mongodb@6 — its declared peer
 * range) rather than mongoose's shared client (mongodb@7):
 *
 * The adapter imports `ObjectId` from its own driver copy, so handing it
 * mongoose's client makes bson7 try to serialize bson6 ObjectIds — every
 * `_id`-bearing adapter query dies with "Unsupported BSON version"
 * (reproduced during Phase 5 testing; string-keyed queries happened to work,
 * which is why the failure is easy to miss).
 *
 * Two small, self-consistent pools result: mongoose for all ODM access,
 * this one only for Auth.js's OAuth adapter calls (credentials sign-in and
 * JWT session reads never touch the adapter). The adapter contract forbids
 * closing the client, so it lives for the process — cached on `globalThis`
 * so dev hot-reloads do not accumulate pools. The URI is a server secret;
 * the pool is capped at 2 connections because usage is rare.
 */
const globalWithAdapterClient = global as typeof globalThis & {
  __chessverseAdapterClient?: MongoClient;
};

function getAdapterClient(): MongoClient {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error(
      "MONGODB_URI is not set. Add it to .env.local (see .env.example).",
    );
  }
  globalWithAdapterClient.__chessverseAdapterClient ??= new MongoClient(uri, {
    maxPoolSize: 2,
    serverSelectionTimeoutMS: 10_000,
  });
  return globalWithAdapterClient.__chessverseAdapterClient;
}

/**
 * Adapter proxy: the underlying MongoDB adapter is built on first use, so
 * merely importing this module never opens a connection. Method calls are
 * bound to the resolved instance so Auth.js can call `adapter.createUser(...)`
 * etc. transparently.
 */
function lazyMongoAdapter(): MongoAdapterInstance {
  let instance: MongoAdapterInstance | undefined;
  const resolve = (): MongoAdapterInstance => {
    instance ??= MongoDBAdapter(getAdapterClient());
    return instance;
  };
  return new Proxy({} as MongoAdapterInstance, {
    get(_target, property) {
      const value = Reflect.get(resolve() as object, property) as unknown;
      return typeof value === "function"
        ? (value as (...args: unknown[]) => unknown).bind(resolve())
        : value;
    },
  });
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt" },
  adapter: lazyMongoAdapter(),
  // Self-hosted on Vercel + Railway: trust the proxy-set host header.
  trustHost: true,
  pages: { signIn: "/signin" },
  providers: [
    Credentials({
      id: "credentials",
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(raw) {
        const parsed = credentialsSchema.safeParse(raw);
        // Same response for malformed input and wrong credentials: never
        // reveal which part failed.
        if (!parsed.success) return null;
        await connectDB();
        const user = await User.findOne({ email: parsed.data.email }).select(
          "+passwordHash",
        );
        if (!user?.passwordHash) return null;
        const valid = await verifyPassword(
          user.passwordHash,
          parsed.data.password,
        );
        if (!valid) return null;
        return {
          id: user._id.toString(),
          name: user.name ?? user.username,
          email: user.email,
          image: user.image ?? undefined,
        };
      },
    }),
    ...(googleEnabled
      ? [
          Google({
            // Deliberate (D12): an email that already has a password account
            // must not be silently linked to a Google identity.
            allowDangerousEmailAccountLinking: false,
          }),
        ]
      : []),
  ],
  callbacks: {
    session({ session, token }) {
      // The JWT carries the account id in `sub`; expose it as user.id so
      // every owner-scoped query can use the session without a DB lookup.
      if (session.user && typeof token.sub === "string") {
        session.user.id = token.sub;
      }
      return session;
    },
  },
  events: {
    async createUser({ user }) {
      // OAuth users are created by the adapter with no ChessVerse marker;
      // the dashboard counts only `chessverse: true` documents because the
      // shared cluster's `users` collection also holds other projects' rows.
      try {
        await connectDB();
        await User.updateOne({ _id: user.id }, { $set: { chessverse: true } });
      } catch (error) {
        console.error(
          "[auth] could not mark a new account as a ChessVerse account",
          error,
        );
      }
    },
  },
});

declare module "next-auth" {
  interface Session {
    user: { id: string } & DefaultSession["user"];
  }
}
