import fs from "node:fs";
import path from "node:path";

const dir = process.env.PGLITE_DATA_DIR || path.join(process.cwd(), ".data", "pglite");
if (process.env.DATABASE_URL) {
  console.error("Refusing to reset: DATABASE_URL is set. Delete data manually in the hosted database.");
  process.exit(1);
}
fs.rmSync(dir, { recursive: true, force: true });
console.log("Local database removed. It will be recreated and seeded on the next start or db:seed run.");
process.exit(0);
