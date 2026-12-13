import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/db/schema";
import { getServerEnv } from "@/lib/env";
import { logger } from "@/lib/logger";

type Database = NodePgDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  __prepaloudPool?: Pool;
  __prepaloudDb?: Database;
};

export function getDb(): Database {
  if (globalForDb.__prepaloudDb) {
    return globalForDb.__prepaloudDb;
  }

  const { DATABASE_URL } = getServerEnv();
  let pool = globalForDb.__prepaloudPool;
  if (!pool) {
    pool = new Pool({
      connectionString: DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
    pool.on("error", (error) => {
      logger.error("Unexpected PostgreSQL pool error", {
        event: "db.pool_error",
        error,
      });
    });
  }

  const db = drizzle({ client: pool, schema });

  globalForDb.__prepaloudPool = pool;
  globalForDb.__prepaloudDb = db;

  return db;
}
