import { NextResponse } from "next/server";
import { authenticateRequest } from "@/server/auth";
import { jsonError } from "@/server/http";
import { listOrders, placeOrder } from "@/server/services/commerce";

export async function GET(request: Request) {
  try {
    const user = await authenticateRequest(request);
    return NextResponse.json({ orders: await listOrders(user) });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(request: Request) {
  try {
    const user = await authenticateRequest(request);
    const body = await request.json();
    return NextResponse.json(await placeOrder(user, body), { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
