import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { AppError } from "@/lib/errors";
import { getDb } from "@/server/db";
import { dishes, groupOrderItems, groupOrders, restaurants } from "@/server/db/schema";
import { jsonError } from "@/server/http";

export async function GET(
  _request: Request,
  context: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await context.params;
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

    const expired = group.expiresAt.getTime() <= Date.now();
    const rows = await db
      .select({
        item: groupOrderItems,
        dish: dishes,
        restaurant: {
          id: restaurants.id,
          name: restaurants.name,
          isOpen: restaurants.isOpen,
        },
      })
      .from(groupOrderItems)
      .innerJoin(dishes, eq(groupOrderItems.dishId, dishes.id))
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(eq(groupOrderItems.code, code));

    let total = 0;
    const items = rows.map((r) => {
      const lineTotal = r.dish.price * r.item.quantity;
      total += lineTotal;
      return {
        id: r.item.id,
        member_name: r.item.memberName,
        allergens: r.item.allergens,
        dish_id: r.dish.id,
        dish_name: r.dish.name,
        unit_price: r.dish.price,
        quantity: r.item.quantity,
        line_total: lineTotal,
        restaurant_id: r.restaurant.id,
        restaurant_name: r.restaurant.name,
      };
    });

    return NextResponse.json({
      code: group.code,
      restaurant_id: group.restaurantId,
      expired,
      expires_at: group.expiresAt.toISOString(),
      items,
      subtotal: total,
      total,
    });
  } catch (err) {
    return jsonError(err);
  }
}
