import path from "node:path";
import ws from "ws";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { migrate } from "drizzle-orm/neon-serverless/migrator";
import * as schema from "./schema";
import type { DB } from "./index";

async function main() {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    console.log("No DATABASE_URL set. Skipping remote migration (local PGlite migrates automatically on app start).");
    return;
  }
  neonConfig.webSocketConstructor = ws as unknown as typeof WebSocket;
  neonConfig.poolQueryViaFetch = true;
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = drizzle(pool, { schema });
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  console.log("PostgreSQL migrations applied.");

  const existing = await db.select({ id: schema.users.id }).from(schema.users).limit(1);
  if (existing.length === 0) {
    console.log("Empty database detected — seeding initial roles, settings, and demo data...");
    const { seedDatabase } = await import("./seed");
    await seedDatabase(db as unknown as DB);
  }
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
