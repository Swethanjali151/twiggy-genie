import { NextResponse } from "next/server";
import { advanceOpenOrders } from "@/server/services/commerce";
import { jsonError } from "@/server/http";

export async function GET(request: Request) {
  try {
    const authHeader = request.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json(
        {
          error: {
            code: "UNAUTHENTICATED",
            message: "Invalid cron authorization.",
            hint: "Provide matching CRON_SECRET bearer token.",
          },
        },
        { status: 401 },
      );
    }
    const result = await advanceOpenOrders();
    return NextResponse.json(result);
  } catch (err) {
    return jsonError(err);
  }
}
