import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { normalizeAllergensList } from "@/server/auth";
import { getDb } from "@/server/db";
import { dishes, groupOrderItems, groupOrders, restaurants } from "@/server/db/schema";
import { jsonError } from "@/server/http";
import { assertCartRestaurantCompatible, assertDishAllowed, DietSchema } from "@/server/policy";
import { checkRateLimit, getClientIp } from "@/server/rate-limit";

const JoinItemSchema = z.object({
  member_name: z.string().min(1).max(60),
  diet: DietSchema.default("veg"),
  allergens: z.array(z.string()).default([]),
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(20).default(1),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  try {
    const ip = getClientIp(request);
    const rl = checkRateLimit(`group_join:${ip}`, 30, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION",
            message: "Too many group-order requests. Please wait a minute.",
            hint: "Limit is 30 requests per minute per IP.",
          },
        },
        { status: 429 },
      );
    }

    const { code } = await context.params;
    const body = await request.json();
    const input = JoinItemSchema.parse(body);
    const normalizedAllergens = normalizeAllergensList(input.allergens);

    const db = getDb();
    const [group] = await db
      .select()
      .from(groupOrders)
      .where(eq(groupOrders.code, code))
      .limit(1);

    if (!group) {
      throw new AppError(
        "NOT_FOUND",
        `Group order "${code}" was not found.`,
        "Check the share link code.",
      );
    }

    if (group.expiresAt.getTime() <= Date.now()) {
      throw new AppError(
        "CONFIRMATION_EXPIRED",
        "This group order link has expired (2-hour limit).",
        "Ask the host to create a new group order link.",
      );
    }

    const [dishRow] = await db
      .select({
        dish: dishes,
        restaurant: {
          id: restaurants.id,
          name: restaurants.name,
          isOpen: restaurants.isOpen,
        },
      })
      .from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(eq(dishes.id, input.dish_id))
      .limit(1);

    if (!dishRow) {
      throw new AppError(
        "NOT_FOUND",
        `Dish ${input.dish_id} was not found.`,
        "Check the dish_id (e.g. D0001).",
      );
    }

    // Same policy checks enforced for every friend joining the group order.
    assertDishAllowed(
      { diet: input.diet, allergens: normalizedAllergens },
      {
        id: dishRow.dish.id,
        name: dishRow.dish.name,
        vegType: dishRow.dish.vegType,
        jainFriendly: dishRow.dish.jainFriendly,
        allergens: dishRow.dish.allergens,
      },
      dishRow.restaurant,
    );

    assertCartRestaurantCompatible(group.restaurantId, dishRow.restaurant.id);

    const itemId = `gi_${randomUUID()}`;
    await db.insert(groupOrderItems).values({
      id: itemId,
      code,
      memberName: input.member_name.trim(),
      allergens: normalizedAllergens,
      dishId: dishRow.dish.id,
      quantity: input.quantity,
    });

    if (!group.restaurantId) {
      await db
        .update(groupOrders)
        .set({ restaurantId: dishRow.restaurant.id })
        .where(eq(groupOrders.code, code));
    }

    return NextResponse.json(
      {
        id: itemId,
        member_name: input.member_name.trim(),
        dish_id: dishRow.dish.id,
        dish_name: dishRow.dish.name,
        quantity: input.quantity,
      },
      { status: 201 },
    );
  } catch (err) {
    return jsonError(err);
  }
}
