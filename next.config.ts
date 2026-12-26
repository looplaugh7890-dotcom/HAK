import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /*
   * Cache Components / PPR are intentionally NOT enabled. ChessVerse serves a
   * large amount of request-time MongoDB data (game library, dashboard stats,
   * session-scoped settings) which does not fit the cached-routes model yet.
   * Revisit if we later introduce cached public content.
   */
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  /*
   * Native / heavyweight server-only packages stay out of the Next bundle:
   * mongoose owns its own connection lifecycle, @node-rs/argon2 ships
   * prebuilt native binaries that must be require()d as-is, and the mongodb
   * driver keeps a single runtime copy for mongoose and the Auth.js adapter
   * (Phase 5 — see src/lib/auth.ts getAdapterClient).
   */
  serverExternalPackages: ["mongoose", "@node-rs/argon2", "mongodb"],
};

export default nextConfig;
