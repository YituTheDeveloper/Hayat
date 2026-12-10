import { Pool } from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema.js";

export type HayatDatabase = NodePgDatabase<typeof schema>;
export type DatabaseConnection = { db: HayatDatabase; pool: Pool };

export function createDatabase(connectionString = process.env.DATABASE_URL): DatabaseConnection {
  if (!connectionString) throw new Error("DATABASE_URL is required to connect to PostgreSQL.");
  const pool = new Pool({
    connectionString,
    max: Number(process.env.DATABASE_POOL_MAX ?? 8),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    application_name: "hayat-hospital",
  });
  const db = drizzle(pool, { schema });
  return { db, pool };
}

export * from "./schema.js";
