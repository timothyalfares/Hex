import { createDb, schema } from "@hex/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { organization } from "better-auth/plugins";

function buildAuth() {
  const db = createDb();
  return betterAuth({
    database: drizzleAdapter(db, {
      provider: "pg",
      schema,
    }),
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
    emailAndPassword: {
      enabled: true,
    },
    plugins: [organization()],
  });
}

let cachedAuth: ReturnType<typeof buildAuth> | null = null;

/**
 * Lazy Better Auth factory so builds and unit tests do not require a live DB connection.
 */
export function getAuth() {
  if (!cachedAuth) {
    cachedAuth = buildAuth();
  }
  return cachedAuth;
}
