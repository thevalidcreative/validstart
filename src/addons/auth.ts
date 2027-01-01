import type { Addon } from "../core/types.js";
import { importExt } from "./database.js";

/** Tables Better Auth expects, for both dialects. */
function schema(pg: boolean): string {
  const table = pg ? "pgTable" : "sqliteTable";
  const bool = (name: string) =>
    pg ? `boolean("${name}")` : `integer("${name}", { mode: "boolean" })`;
  const time = (name: string) =>
    pg ? `timestamp("${name}")` : `integer("${name}", { mode: "timestamp_ms" })`;
  const stamp = (key: string, name: string) => {
    const calls = [time(name), ".notNull()", ".$defaultFn(() => new Date()),"];
    return `  ${key}: ${calls.join("\n    ")}\n`;
  };
  const stamps = stamp("createdAt", "created_at") + stamp("updatedAt", "updated_at");
  const userId = `  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
`;
  return `import { ${pg ? "boolean, pgTable, text, timestamp" : "integer, sqliteTable, text"} } from "drizzle-orm/${pg ? "pg" : "sqlite"}-core";

// The tables Better Auth needs. https://www.better-auth.com/docs/concepts/database

export const user = ${table}("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: ${bool("email_verified")}.notNull().default(false),
  image: text("image"),
${stamps}});

export const session = ${table}("session", {
  id: text("id").primaryKey(),
  expiresAt: ${time("expires_at")}.notNull(),
  token: text("token").notNull().unique(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
${userId}${stamps}});

export const account = ${table}("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: ${time("access_token_expires_at")},
  refreshTokenExpiresAt: ${time("refresh_token_expires_at")},
  scope: text("scope"),
  password: text("password"),
${userId}${stamps}});

export const verification = ${table}("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: ${time("expires_at")}.notNull(),
${stamps}});
`;
}

export const auth: Addon = {
  id: "auth",
  label: "Authentication",
  hint: "email and password with Better Auth, needs a database",
  requires: [["sqlite", "postgres"]],
  apply(ctx, draft, template) {
    const pg = ctx.has("postgres");
    const ext = importExt(template);
    draft.pkg.dependencies.push("better-auth");
    draft.files[`src/db/auth-schema.${ctx.ext}`] = schema(pg);
    draft.files[`src/auth.${ctx.ext}`] = `import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db, schema } from "./db/index${ext}";

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, { provider: "${pg ? "pg" : "sqlite"}", schema }),
  emailAndPassword: { enabled: true },
});
`;
    draft.env.push(
      {
        key: "BETTER_AUTH_SECRET",
        value: "",
        comment: "At least 32 random characters",
        generate: true,
      },
      { key: "BETTER_AUTH_URL", value: "http://localhost:3000" },
    );
    draft.layout[`src/auth.${ctx.ext}`] = "sign-in settings (Better Auth)";
  },
};
