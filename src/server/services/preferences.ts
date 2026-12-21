import { randomUUID } from "node:crypto";
import { and, desc, eq, gte } from "drizzle-orm";
import { getDb } from "@/server/db";
import { orderPreferences, restaurants } from "@/server/db/schema";

/**
 * Records (user_id, restaurant_id, dish_ids, order_count) after an order is placed.
 * Memory lives in Postgres, never only in the system prompt.
 */
export async function recordOrderPreference(
  userId: string,
  restaurantId: string,
  dishIds: string[],
) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(orderPreferences)
    .where(
      and(
        eq(orderPreferences.userId, userId),
        eq(orderPreferences.restaurantId, restaurantId),
      ),
    )
    .limit(1);

  if (existing) {
    await db
      .update(orderPreferences)
      .set({
        dishIds,
        orderCount: existing.orderCount + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(orderPreferences.id, existing.id),
          eq(orderPreferences.userId, userId),
        ),
      );
    return existing.orderCount + 1;
  }

  await db.insert(orderPreferences).values({
    id: `pref_${randomUUID()}`,
    userId,
    restaurantId,
    dishIds,
    orderCount: 1,
  });
  return 1;
}

/**
 * Returns one-tap "your usual from X?" suggestions for restaurants ordered >= 2 times.
 */
export async function getUsualSuggestions(userId: string) {
  const db = getDb();
  const rows = await db
    .select({
      restaurantId: orderPreferences.restaurantId,
      restaurantName: restaurants.name,
      dishIds: orderPreferences.dishIds,
      orderCount: orderPreferences.orderCount,
    })
    .from(orderPreferences)
    .innerJoin(restaurants, eq(orderPreferences.restaurantId, restaurants.id))
    .where(
      and(
        eq(orderPreferences.userId, userId),
        gte(orderPreferences.orderCount, 2),
      ),
    )
    .orderBy(desc(orderPreferences.orderCount))
    .limit(3);

  return rows.map((r) => ({
    restaurant_id: r.restaurantId,
    restaurant_name: r.restaurantName,
    dish_ids: r.dishIds,
    order_count: r.orderCount,
    prompt: `Your usual from ${r.restaurantName}?`,
  }));
}
