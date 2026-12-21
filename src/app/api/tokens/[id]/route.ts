import { NextResponse } from "next/server";
import { requireUser, revokeUserToken } from "@/server/auth";
import { jsonError } from "@/server/http";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    const revoked = await revokeUserToken(user.id, id);
    return NextResponse.json({ revoked });
  } catch (err) {
    return jsonError(err);
  }
}
