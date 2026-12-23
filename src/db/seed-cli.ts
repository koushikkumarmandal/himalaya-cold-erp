import { sql } from "drizzle-orm";
import { closeDb, getDb } from "./index";

async function main() {
  const db = await getDb();
  const rows = await db.execute(sql`select
    (select count(*)::int from farmers) as farmers,
    (select count(*)::int from bonds) as bonds,
    (select count(*)::int from packets) as packets,
    (select count(*)::int from invoices) as invoices`);
  console.log("Database ready.", rows);
  await closeDb();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
