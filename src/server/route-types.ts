import type { NextRequest } from "next/server";
import type { DB } from "@/db";

export type RouteContext = {
  req: NextRequest;
  db: DB;
  path: string[];
  params: URLSearchParams;
  method: string;
};
