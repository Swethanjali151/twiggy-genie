import { NextResponse } from "next/server";
import { requireUser, updateUserProfile } from "@/server/auth";
import { jsonError } from "@/server/http";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    return NextResponse.json({ user });
  } catch (err) {
    return jsonError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request);
    const body = await request.json();
    const updated = await updateUserProfile(user.id, body);
    return NextResponse.json({ user: updated });
  } catch (err) {
    return jsonError(err);
  }
}
