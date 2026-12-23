import path from "node:path";
import ws from "ws";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle as drizzleNeon, type NeonDatabase } from "drizzle-orm/neon-serverless";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import * as schema from "./schema";
import { users } from "./schema";

export type DB = NeonDatabase<typeof schema>;

type GlobalDb = typeof globalThis & {
  __coldErpDb?: Promise<DB>;
  __coldErpPool?: Pool;
};

const g = globalThis as GlobalDb;

async function initDb(): Promise<DB> {
  const url = process.env.DATABASE_URL?.trim();

  if (url) {
    // Neon serverless PostgreSQL (production / hosted mode)
    neonConfig.webSocketConstructor = ws as unknown as typeof WebSocket;
    neonConfig.poolQueryViaFetch = true;
    const pool = new Pool({ connectionString: url, max: 5 });
    g.__coldErpPool = pool;
    return drizzleNeon(pool, { schema }) as unknown as DB;
  }

  // Local embedded PostgreSQL (PGlite) for development and preview.
  // Files live in .data/pglite and persist between restarts.
  const { PGlite } = await import("@electric-sql/pglite");
  const fs = await import("node:fs");
  const dataDir = process.env.PGLITE_DATA_DIR || path.join(process.cwd(), ".data", "pglite");
  fs.mkdirSync(path.dirname(dataDir), { recursive: true });
  const client = new PGlite(dataDir);
  const localDb = drizzlePglite(client, { schema });
  await migratePglite(localDb, { migrationsFolder: path.join(process.cwd(), "drizzle") });

  const existing = await localDb.select({ id: users.id }).from(users).limit(1);
  if (existing.length === 0) {
    const { seedDatabase } = await import("./seed");
    await seedDatabase(localDb as unknown as DB);
  }
  return localDb as unknown as DB;
}

export function getDb(): Promise<DB> {
  if (!g.__coldErpDb) {
    g.__coldErpDb = initDb().catch((err) => {
      g.__coldErpDb = undefined;
      throw err;
    });
  }
  return g.__coldErpDb;
}

export async function closeDb(): Promise<void> {
  if (g.__coldErpPool) {
    await g.__coldErpPool.end();
    g.__coldErpPool = undefined;
  }
  g.__coldErpDb = undefined;
}
