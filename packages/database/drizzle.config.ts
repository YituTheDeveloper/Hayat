import { resolve } from "node:path";
import { defineConfig } from "drizzle-kit";

process.loadEnvFile(resolve(process.cwd(), "../../.env"));

export default defineConfig({
  schema: "./src/schema.ts",
  out: "./migrations",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL ?? "" },
  strict: true,
  verbose: true,
});
