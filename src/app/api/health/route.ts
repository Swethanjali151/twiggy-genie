import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/server/db";

export async function GET() {
  let dbStatus: "ok" | "unconfigured" | "error" = "unconfigured";

  if (process.env.DATABASE_URL) {
    try {
      const db = getDb();
      await db.execute(sql`select 1`);
      dbStatus = "ok";
    } catch {
      dbStatus = "error";
    }
  }

  const healthy = dbStatus !== "error";
  return NextResponse.json(
    {
      status: healthy ? "ok" : "degraded",
      db: dbStatus,
      sim_speed: Number(process.env.SIM_SPEED || "1"),
      timestamp: new Date().toISOString(),
    },
    { status: healthy ? 200 : 503 },
  );
}
