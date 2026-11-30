import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/lib/db/schema/index.ts",
  out: "./drizzle",
  // `generate` needs no connection. `migrate` and `push` read DATABASE_URL.
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
});
