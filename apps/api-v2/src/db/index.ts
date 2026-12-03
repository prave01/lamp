import { sql } from "drizzle-orm/sql";
import { drizzle } from "drizzle-orm/node-postgres";
import { getConfig } from "../config";
import { Pool } from "pg";
import { relations } from "./schema/index";

const { DATABASE_URL } = getConfig("server");

const g = globalThis as unknown as { pgPool: Pool };
const pool = g.pgPool ?? new Pool({ connectionString: DATABASE_URL, max: 10 });
g.pgPool = pool;

export const db = drizzle({
  client: pool,
  relations,
});

export async function checkDatabaseConnection() {
  try {
    await db.execute(sql`SELECT 1`);
    console.log("PostgreSQL connection established");
    console.log("pg pool", {
      total: pool.totalCount,
      idle: pool.idleCount,
      waiting: pool.waitingCount,
    });
  } catch (error) {
    throw new Error("Unable to connect to PostgreSQL", {
      cause: error,
    });
  }
}
