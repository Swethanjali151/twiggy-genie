import { NextResponse } from "next/server";
import {
  CreateTokenInputSchema,
  issueTokenForUser,
  listUserTokens,
  requireUser,
} from "@/server/auth";
import { jsonError } from "@/server/http";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    const tokens = await listUserTokens(user.id);
    return NextResponse.json({ tokens });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const body = await request.json().catch(() => ({}));
    const input = CreateTokenInputSchema.parse(body);
    // Plaintext token is returned ONCE here; only SHA-256 hash is stored in DB.
    const issued = await issueTokenForUser(user.id, input.label);
    return NextResponse.json(issued, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
