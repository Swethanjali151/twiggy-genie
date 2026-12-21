import { NextResponse } from "next/server";
import { authenticateRequest } from "@/server/auth";
import { jsonError } from "@/server/http";
import { cancelOrder } from "@/server/services/commerce";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await authenticateRequest(request);
    const { id } = await context.params;
    return NextResponse.json(await cancelOrder(user, { order_id: id }));
  } catch (err) {
    return jsonError(err);
  }
}
