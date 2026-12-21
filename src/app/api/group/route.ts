import { randomBytes, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { GROUP_TTL_MS } from "@/server/policy";
import { requireUser } from "@/server/auth";
import { getDb } from "@/server/db";
import { groupOrders } from "@/server/db/schema";
import { jsonError } from "@/server/http";

const CreateGroupSchema = z.object({
  restaurant_id: z.string().min(1).optional(),
});

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const body = await request.json().catch(() => ({}));
    const input = CreateGroupSchema.parse(body);

    const db = getDb();
    const code = randomBytes(4).toString("base64url");
    const expiresAt = new Date(Date.now() + GROUP_TTL_MS);

    await db.insert(groupOrders).values({
      code,
      hostUserId: user.id,
      restaurantId: input.restaurant_id ?? null,
      expiresAt,
    });

    return NextResponse.json(
      {
        code,
        share_path: `/g/${code}`,
        expires_at: expiresAt.toISOString(),
        id: `grp_${randomUUID()}`,
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof AppError) return jsonError(err);
    return jsonError(err);
  }
}
