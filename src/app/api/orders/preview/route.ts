import { NextResponse } from "next/server";
import { authenticateRequest } from "@/server/auth";
import { jsonError } from "@/server/http";
import { previewOrder } from "@/server/services/commerce";

export async function POST(request: Request) {
  try {
    const user = await authenticateRequest(request);
    return NextResponse.json(await previewOrder(user));
  } catch (err) {
    return jsonError(err);
  }
}
