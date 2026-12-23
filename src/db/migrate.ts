import path from "node:path";
import ws from "ws";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { migrate } from "drizzle-orm/neon-serverless/migrator";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log("No DATABASE_URL set. Local PGlite migrations run automatically on first app start.");
    return;
  }
  neonConfig.webSocketConstructor = ws as unknown as typeof WebSocket;
  neonConfig.poolQueryViaFetch = true;
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = drizzle(pool);
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  console.log("Neon migrations applied.");
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
