import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, ilike, isNull, lte, notInArray, or } from "drizzle-orm";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getDb } from "@/server/db";
import {
  cartItems,
  carts,
  confirmations,
  dishes,
  orderEvents,
  orders,
  restaurants,
  type OrderItemSnapshot,
} from "@/server/db/schema";
import { computeEtaMinutes } from "@/server/geo/eta";
import {
  assertCartRestaurantCompatible,
  assertConfirmationValid,
  assertDishAllowed,
  assertHighValueConfirmed,
  assertRestaurantOpen,
  checkDish,
  computeCartHash,
  computeTotals,
  CONFIRMATION_TTL_MS,
  generateConfirmationId,
  normalizeAllergen,
  requiresHighValueConfirmation,
  type PolicyViolation,
  type UserPolicyProfile,
} from "@/server/policy";
import {
  assertOrderCancellable,
  computeRemainingEtaMinutes,
  getPendingTransitions,
  simulateOrderStatus,
} from "@/server/sim/lifecycle";

export const SearchRestaurantsInputSchema = z.object({
  city: z.string().min(1).optional(),
  cuisine: z.string().min(1).optional(),
  veg_only: z.boolean().optional(),
  max_price: z.number().int().positive().optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta_minutes: z.number().int().positive().optional(),
  min_spice: z.number().int().min(0).max(5).optional(),
  max_spice: z.number().int().min(0).max(5).optional(),
  query: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(30).default(10),
  include_closed: z.boolean().default(false),
});

export const GetMenuInputSchema = z.object({
  restaurant_id: z.string().min(1),
  include_unsafe: z.boolean().default(false),
  min_spice: z.number().int().min(0).max(5).optional(),
  max_spice: z.number().int().min(0).max(5).optional(),
  max_price: z.number().int().positive().optional(),
  query: z.string().min(1).optional(),
});

export const AddToCartInputSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(0).max(20).default(1),
  mode: z.enum(["set", "add"]).default("add"),
  clear_existing: z.boolean().default(false),
});

export const PlaceOrderInputSchema = z.object({
  confirmation_id: z.string().min(1).optional(),
  acknowledge_high_value: z.boolean().optional(),
  confirm_high_value: z.boolean().optional(),
});

export const OrderIdInputSchema = z.object({
  order_id: z.string().min(1),
});

function summarizeHiddenReasons(
  user: { diet: string; allergens: string[] },
  hiddenCount: number,
  reasonCounts: Map<string, number>,
): string | null {
  if (hiddenCount === 0) return null;
  const parts: string[] = [];
  if (reasonCounts.has("ALLERGEN_CONFLICT") && user.allergens.length > 0) {
    parts.push(`contain ${user.allergens.map(normalizeAllergen).join("/")}`);
  }
  if (reasonCounts.has("DIET_CONFLICT")) {
    parts.push(`conflict with ${user.diet} diet`);
  }
  if (reasonCounts.has("RESTAURANT_CLOSED")) {
    parts.push("restaurant closed");
  }
  const reasonText = parts.length > 0 ? `: ${parts.join(", ")}` : "";
  return `${hiddenCount} dish${hiddenCount === 1 ? "" : "es"} hidden${reasonText}`;
}

async function getOrCreateCart(userId: string) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, userId))
    .limit(1);

  if (existing) return existing;

  const [created] = await db
    .insert(carts)
    .values({
      id: `cart_${randomUUID()}`,
      userId,
      restaurantId: null,
      version: 1,
    })
    .returning();
  return created!;
}

export async function searchRestaurants(
  user: UserPolicyProfile,
  rawInput: unknown,
) {
  const input = SearchRestaurantsInputSchema.parse(rawInput ?? {});
  const db = getDb();
  const targetCity = input.city ?? user.city;

  const rConditions = [ilike(restaurants.city, targetCity)];
  if (input.cuisine) {
    rConditions.push(ilike(restaurants.cuisine, `%${input.cuisine}%`));
  }
  if (input.min_rating !== undefined) {
    rConditions.push(gte(restaurants.rating, input.min_rating));
  }
  if (!input.include_closed) {
    rConditions.push(eq(restaurants.isOpen, true));
  }

  // Never select descriptionRaw!
  const matchedRestaurants = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
      descriptionClean: restaurants.descriptionClean,
      lat: restaurants.lat,
      lng: restaurants.lng,
      rating: restaurants.rating,
      openHours: restaurants.openHours,
      isOpen: restaurants.isOpen,
      priceBand: restaurants.priceBand,
    })
    .from(restaurants)
    .where(and(...rConditions))
    .orderBy(desc(restaurants.rating));

  let totalHiddenCount = 0;
  const reasonCounts = new Map<string, number>();
  const results = [];

  for (const r of matchedRestaurants) {
    const dConditions = [eq(dishes.restaurantId, r.id)];
    if (input.veg_only) dConditions.push(eq(dishes.vegType, "veg"));
    if (input.max_price !== undefined)
      dConditions.push(lte(dishes.price, input.max_price));
    if (input.min_spice !== undefined)
      dConditions.push(gte(dishes.spiceLevel, input.min_spice));
    if (input.max_spice !== undefined)
      dConditions.push(lte(dishes.spiceLevel, input.max_spice));
    if (input.query) {
      const q = `%${input.query}%`;
      const nameMatchesRestaurant =
        r.name.toLowerCase().includes(input.query.toLowerCase()) ||
        r.cuisine.toLowerCase().includes(input.query.toLowerCase());
      if (!nameMatchesRestaurant) {
        dConditions.push(or(ilike(dishes.name, q))!);
      }
    }

    const candidateDishes = await db
      .select()
      .from(dishes)
      .where(and(...dConditions))
      .orderBy(desc(dishes.rating));

    const safeDishes = [];
    for (const d of candidateDishes) {
      const etaMinutes = computeEtaMinutes(
        d.prepMinutes,
        { lat: r.lat, lng: r.lng },
        { lat: user.lat, lng: user.lng },
      );
      if (
        input.max_eta_minutes !== undefined &&
        etaMinutes > input.max_eta_minutes
      ) {
        continue;
      }

      // Always enforce profile diet & allergens via checkDish (single source of truth).
      const safety = checkDish(
        user,
        {
          id: d.id,
          name: d.name,
          vegType: d.vegType,
          jainFriendly: d.jainFriendly,
          allergens: d.allergens,
        },
        input.include_closed
          ? undefined
          : { id: r.id, name: r.name, isOpen: r.isOpen },
      );

      if (!safety.safe) {
        totalHiddenCount += 1;
        for (const c of safety.conflicts) {
          reasonCounts.set(c.code, (reasonCounts.get(c.code) ?? 0) + 1);
        }
        continue;
      }

      safeDishes.push({
        id: d.id,
        name: d.name,
        veg_type: d.vegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prep_minutes: d.prepMinutes,
        eta_minutes: etaMinutes,
        rating: d.rating,
      });
    }

    if (safeDishes.length === 0) continue;

    results.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description_clean: r.descriptionClean,
      rating: r.rating,
      open_hours: r.openHours,
      is_open: r.isOpen,
      price_band: r.priceBand,
      eta_minutes: Math.min(...safeDishes.map((d) => d.eta_minutes)),
      min_safe_dish_price: Math.min(...safeDishes.map((d) => d.price)),
      safe_dish_count: safeDishes.length,
      matching_dishes: safeDishes.slice(0, 5),
    });

    if (results.length >= input.limit) break;
  }

  return {
    city: targetCity,
    count: results.length,
    hidden_count: totalHiddenCount,
    hidden_reason_summary: summarizeHiddenReasons(
      user,
      totalHiddenCount,
      reasonCounts,
    ),
    restaurants: results,
  };
}

export async function getMenu(user: UserPolicyProfile, rawInput: unknown) {
  const input = GetMenuInputSchema.parse(rawInput);
  const db = getDb();

  // Never select descriptionRaw!
  const [restaurant] = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
      descriptionClean: restaurants.descriptionClean,
      lat: restaurants.lat,
      lng: restaurants.lng,
      rating: restaurants.rating,
      openHours: restaurants.openHours,
      isOpen: restaurants.isOpen,
      priceBand: restaurants.priceBand,
    })
    .from(restaurants)
    .where(eq(restaurants.id, input.restaurant_id))
    .limit(1);

  if (!restaurant) {
    throw new AppError(
      "NOT_FOUND",
      `Restaurant ${input.restaurant_id} was not found.`,
      "Use search_restaurants to find valid restaurant IDs (e.g., R001).",
    );
  }

  const dishConditions = [eq(dishes.restaurantId, restaurant.id)];
  if (input.min_spice !== undefined) {
    dishConditions.push(gte(dishes.spiceLevel, input.min_spice));
  }
  if (input.max_spice !== undefined) {
    dishConditions.push(lte(dishes.spiceLevel, input.max_spice));
  }
  if (input.max_price !== undefined) {
    dishConditions.push(lte(dishes.price, input.max_price));
  }
  if (input.query) {
    dishConditions.push(ilike(dishes.name, `%${input.query}%`));
  }

  const rows = await db
    .select()
    .from(dishes)
    .where(and(...dishConditions))
    .orderBy(dishes.id);

  let hiddenUnsafeCount = 0;
  const returnedDishes = [];

  for (const d of rows) {
    const check = checkDish(
      user,
      {
        id: d.id,
        name: d.name,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        allergens: d.allergens,
      },
      { id: restaurant.id, name: restaurant.name, isOpen: restaurant.isOpen },
    );

    if (!check.safe) {
      hiddenUnsafeCount += 1;
      if (!input.include_unsafe) continue;
    }

    const etaMinutes = computeEtaMinutes(
      d.prepMinutes,
      { lat: restaurant.lat, lng: restaurant.lng },
      { lat: user.lat, lng: user.lng },
    );

    returnedDishes.push({
      id: d.id,
      restaurant_id: d.restaurantId,
      name: d.name,
      veg_type: d.vegType,
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: d.allergens,
      price: d.price,
      prep_minutes: d.prepMinutes,
      eta_minutes: etaMinutes,
      rating: d.rating,
      safe: check.safe,
      conflicts: check.conflicts as PolicyViolation[],
    });
  }

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description_clean: restaurant.descriptionClean,
      rating: restaurant.rating,
      open_hours: restaurant.openHours,
      is_open: restaurant.isOpen,
      price_band: restaurant.priceBand,
    },
    dish_count: returnedDishes.length,
    hidden_unsafe_count: hiddenUnsafeCount,
    dishes: returnedDishes,
  };
}

export async function addToCart(user: UserPolicyProfile, rawInput: unknown) {
  const input = AddToCartInputSchema.parse(rawInput);
  const db = getDb();
  const cart = await getOrCreateCart(user.id);

  // Upsert remove semantics: quantity === 0 removes the line.
  if (input.quantity === 0) {
    await db
      .delete(cartItems)
      .where(
        and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, input.dish_id)),
      );
    const remaining = await db
      .select({ dishId: cartItems.dishId })
      .from(cartItems)
      .where(eq(cartItems.cartId, cart.id));

    await db
      .update(carts)
      .set({
        restaurantId: remaining.length === 0 ? null : cart.restaurantId,
        version: cart.version + 1,
        updatedAt: new Date(),
      })
      .where(and(eq(carts.id, cart.id), eq(carts.userId, user.id)));

    return viewCart(user);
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
      "Use get_menu to find valid dish IDs (e.g., D0001).",
    );
  }

  // Single source of truth: checkDish enforces closed, allergen, and diet rules.
  assertDishAllowed(
    user,
    {
      id: dishRow.dish.id,
      name: dishRow.dish.name,
      vegType: dishRow.dish.vegType,
      jainFriendly: dishRow.dish.jainFriendly,
      allergens: dishRow.dish.allergens,
    },
    dishRow.restaurant,
  );

  if (cart.restaurantId !== null && cart.restaurantId !== dishRow.restaurant.id) {
    if (input.clear_existing) {
      await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    } else {
      assertCartRestaurantCompatible(cart.restaurantId, dishRow.restaurant.id);
    }
  }

  const [existingLine] = input.clear_existing
    ? []
    : await db
        .select()
        .from(cartItems)
        .where(
          and(
            eq(cartItems.cartId, cart.id),
            eq(cartItems.dishId, dishRow.dish.id),
          ),
        )
        .limit(1);

  if (existingLine) {
    const nextQty =
      input.mode === "set"
        ? input.quantity
        : Math.min(20, existingLine.quantity + input.quantity);
    await db
      .update(cartItems)
      .set({ quantity: nextQty })
      .where(
        and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishRow.dish.id)),
      );
  } else {
    await db.insert(cartItems).values({
      cartId: cart.id,
      dishId: dishRow.dish.id,
      quantity: input.quantity,
    });
  }

  await db
    .update(carts)
    .set({
      restaurantId: dishRow.restaurant.id,
      version: cart.version + 1,
      updatedAt: new Date(),
    })
    .where(and(eq(carts.id, cart.id), eq(carts.userId, user.id)));

  return viewCart(user);
}

export async function viewCart(user: UserPolicyProfile) {
  const db = getDb();
  const cart = await getOrCreateCart(user.id);
  const rows = await db
    .select({
      cartItem: cartItems,
      dish: dishes,
      restaurant: {
        id: restaurants.id,
        name: restaurants.name,
        city: restaurants.city,
        cuisine: restaurants.cuisine,
        isOpen: restaurants.isOpen,
        lat: restaurants.lat,
        lng: restaurants.lng,
      },
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(cartItems.cartId, cart.id))
    .orderBy(asc(cartItems.dishId));

  if (rows.length === 0) {
    return {
      cart_id: cart.id,
      version: cart.version,
      restaurant: null,
      items: [],
      item_count: 0,
      subtotal: 0,
      total: 0,
      eta_minutes: null,
      requires_high_value_confirm: false,
      address_text: user.addressText,
      warnings: [] as string[],
    };
  }

  const restaurant = rows[0]!.restaurant;
  const totals = computeTotals(
    rows.map((r) => ({
      dishId: r.dish.id,
      quantity: r.cartItem.quantity,
      unitPrice: r.dish.price,
    })),
  );
  const etaMinutes = computeEtaMinutes(
    rows.map((r) => r.dish.prepMinutes),
    { lat: restaurant.lat, lng: restaurant.lng },
    { lat: user.lat, lng: user.lng },
  );

  const warnings: string[] = [];
  if (totals.total > user.budget) {
    warnings.push(
      `Order total ₹${totals.total} exceeds your default profile budget of ₹${user.budget}.`,
    );
  }
  if (requiresHighValueConfirmation(totals.total)) {
    warnings.push(
      `Order total ₹${totals.total} exceeds ₹2,000. Explicit high-value acknowledgment is required before placing.`,
    );
  }
  if (!restaurant.isOpen) {
    warnings.push(`Restaurant ${restaurant.name} is currently closed.`);
  }

  return {
    cart_id: cart.id,
    version: cart.version,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      is_open: restaurant.isOpen,
    },
    items: rows.map((r) => ({
      dish_id: r.dish.id,
      name: r.dish.name,
      veg_type: r.dish.vegType,
      jain_friendly: r.dish.jainFriendly,
      allergens: r.dish.allergens,
      unit_price: r.dish.price,
      quantity: r.cartItem.quantity,
      line_total: r.dish.price * r.cartItem.quantity,
    })),
    item_count: totals.itemCount,
    subtotal: totals.subtotal,
    total: totals.total,
    eta_minutes: etaMinutes,
    requires_high_value_confirm: requiresHighValueConfirmation(totals.total),
    address_text: user.addressText,
    warnings,
  };
}

export async function clearCart(user: UserPolicyProfile) {
  const db = getDb();
  const cart = await getOrCreateCart(user.id);
  await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  await db
    .update(carts)
    .set({
      restaurantId: null,
      version: cart.version + 1,
      updatedAt: new Date(),
    })
    .where(and(eq(carts.id, cart.id), eq(carts.userId, user.id)));
  return viewCart(user);
}

export async function previewOrder(user: UserPolicyProfile) {
  const db = getDb();
  const cart = await getOrCreateCart(user.id);
  const rows = await db
    .select({
      cartItem: cartItems,
      dish: dishes,
      restaurant: {
        id: restaurants.id,
        name: restaurants.name,
        city: restaurants.city,
        isOpen: restaurants.isOpen,
        lat: restaurants.lat,
        lng: restaurants.lng,
      },
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(cartItems.cartId, cart.id));

  if (rows.length === 0) {
    throw new AppError(
      "VALIDATION",
      "Your cart is empty.",
      "Add at least one safe dish with add_to_cart before calling preview_order.",
    );
  }

  const restaurant = rows[0]!.restaurant;
  assertRestaurantOpen(restaurant);

  for (const r of rows) {
    assertDishAllowed(
      user,
      {
        id: r.dish.id,
        name: r.dish.name,
        vegType: r.dish.vegType,
        jainFriendly: r.dish.jainFriendly,
        allergens: r.dish.allergens,
      },
      restaurant,
    );
  }

  const policyItems = rows.map((r) => ({
    dishId: r.dish.id,
    quantity: r.cartItem.quantity,
    unitPrice: r.dish.price,
  }));
  const totals = computeTotals(policyItems);
  const cartHash = computeCartHash(
    user.id,
    restaurant.id,
    policyItems,
    user.addressText,
  );
  const highValue = requiresHighValueConfirmation(totals.total);
  const overBudget = totals.total > user.budget;
  const etaMinutes = computeEtaMinutes(
    rows.map((r) => r.dish.prepMinutes),
    { lat: restaurant.lat, lng: restaurant.lng },
    { lat: user.lat, lng: user.lng },
  );

  const confirmationId = generateConfirmationId();
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);

  await db.insert(confirmations).values({
    id: confirmationId,
    userId: user.id,
    cartId: cart.id,
    cartHash,
    total: totals.total,
    highValue,
    expiresAt,
  });

  const lines = rows.map((r) => ({
    dish_id: r.dish.id,
    name: r.dish.name,
    unit_price: r.dish.price,
    quantity: r.cartItem.quantity,
    line_total: r.dish.price * r.cartItem.quantity,
  }));

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
    },
    lines,
    items: lines,
    subtotal: totals.subtotal,
    total: totals.total,
    address_text: user.addressText,
    eta_minutes: etaMinutes,
    high_value: highValue,
    over_budget: overBudget,
  };
}

export async function placeOrder(user: UserPolicyProfile, rawInput: unknown) {
  const input = PlaceOrderInputSchema.parse(rawInput ?? {});
  if (!input.confirmation_id) {
    throw new AppError(
      "CONFIRMATION_REQUIRED",
      "place_order requires a valid confirmation_id from preview_order.",
      "Call preview_order first, confirm with the user, then pass confirmation_id to place_order.",
    );
  }

  const ackHighValue =
    input.acknowledge_high_value ?? input.confirm_high_value;

  const db = getDb();

  // Check confirmation record first for idempotent replay or ownership check.
  const [confirmation] = await db
    .select()
    .from(confirmations)
    .where(eq(confirmations.id, input.confirmation_id))
    .limit(1);

  if (!confirmation || confirmation.userId !== user.id) {
    throw new AppError(
      "CONFIRMATION_INVALID",
      "Confirmation id was not found or does not belong to this user.",
      "Call preview_order with your own account to obtain a valid confirmation_id.",
    );
  }

  // Idempotent return if this confirmation was already used by the same user.
  if (confirmation.usedAt !== null) {
    const existingOrders = await db
      .select()
      .from(orders)
      .where(
        and(eq(orders.userId, user.id), eq(orders.total, confirmation.total)),
      )
      .orderBy(desc(orders.placedAt))
      .limit(1);
    const prev = existingOrders[0];
    if (prev) {
      return {
        order_id: prev.id,
        status: prev.status,
        restaurant: { id: prev.restaurantId, name: prev.restaurantId },
        subtotal: prev.subtotal,
        total: prev.total,
        address_text: prev.addressText,
        eta_minutes: prev.etaMinutes,
        placed_at: prev.placedAt.toISOString(),
        idempotent_replay: true,
      };
    }
    throw new AppError(
      "CONFIRMATION_INVALID",
      "Confirmation id has already been used.",
      "Call preview_order to obtain a new confirmation_id.",
    );
  }

  const cart = await getOrCreateCart(user.id);
  const rows = await db
    .select({
      cartItem: cartItems,
      dish: dishes,
      restaurant: {
        id: restaurants.id,
        name: restaurants.name,
        isOpen: restaurants.isOpen,
        lat: restaurants.lat,
        lng: restaurants.lng,
      },
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(cartItems.cartId, cart.id));

  if (rows.length === 0) {
    throw new AppError(
      "VALIDATION",
      "Your cart is empty.",
      "Add items with add_to_cart and call preview_order first.",
    );
  }

  const restaurant = rows[0]!.restaurant;
  assertRestaurantOpen(restaurant);

  for (const r of rows) {
    assertDishAllowed(
      user,
      {
        id: r.dish.id,
        name: r.dish.name,
        vegType: r.dish.vegType,
        jainFriendly: r.dish.jainFriendly,
        allergens: r.dish.allergens,
      },
      restaurant,
    );
  }

  const policyItems = rows.map((r) => ({
    dishId: r.dish.id,
    quantity: r.cartItem.quantity,
    unitPrice: r.dish.price,
  }));
  const totals = computeTotals(policyItems);
  const cartHash = computeCartHash(
    user.id,
    restaurant.id,
    policyItems,
    user.addressText,
  );

  assertConfirmationValid(
    {
      id: confirmation.id,
      userId: confirmation.userId,
      cartId: confirmation.cartId,
      cartHash: confirmation.cartHash,
      expiresAt: confirmation.expiresAt,
      usedAt: confirmation.usedAt,
    },
    { userId: user.id, cartId: cart.id, cartHash },
  );

  assertHighValueConfirmed(totals.total, ackHighValue);

  // Atomic single-use claim: only one concurrent caller succeeds.
  const now = new Date();
  const claimed = await db
    .update(confirmations)
    .set({ usedAt: now })
    .where(
      and(
        eq(confirmations.id, input.confirmation_id),
        eq(confirmations.userId, user.id),
        isNull(confirmations.usedAt),
      ),
    )
    .returning({ id: confirmations.id });

  if (claimed.length === 0) {
    throw new AppError(
      "CONFIRMATION_INVALID",
      "Confirmation id was already consumed by a concurrent request.",
      "Retry track_order to view the placed order.",
    );
  }

  const etaMinutes = computeEtaMinutes(
    rows.map((r) => r.dish.prepMinutes),
    { lat: restaurant.lat, lng: restaurant.lng },
    { lat: user.lat, lng: user.lng },
  );

  const snapshot: OrderItemSnapshot[] = rows.map((r) => ({
    dish_id: r.dish.id,
    name: r.dish.name,
    unit_price: r.dish.price,
    quantity: r.cartItem.quantity,
    line_total: r.dish.price * r.cartItem.quantity,
  }));

  const orderId = `ord_${randomUUID()}`;
  await db.insert(orders).values({
    id: orderId,
    userId: user.id,
    restaurantId: restaurant.id,
    status: "PLACED",
    items: snapshot,
    subtotal: totals.subtotal,
    total: totals.total,
    addressText: user.addressText,
    lat: user.lat,
    lng: user.lng,
    etaMinutes,
    placedAt: now,
  });

  await db.insert(orderEvents).values({
    id: `oe_${randomUUID()}`,
    orderId,
    status: "PLACED",
    at: now,
  });

  await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  await db
    .update(carts)
    .set({ restaurantId: null, version: cart.version + 1, updatedAt: now })
    .where(and(eq(carts.id, cart.id), eq(carts.userId, user.id)));

  return {
    order_id: orderId,
    status: "PLACED" as const,
    restaurant: { id: restaurant.id, name: restaurant.name },
    subtotal: totals.subtotal,
    total: totals.total,
    address_text: user.addressText,
    eta_minutes: etaMinutes,
    placed_at: now.toISOString(),
  };
}

export async function trackOrder(user: UserPolicyProfile, rawInput: unknown) {
  const input = OrderIdInputSchema.parse(rawInput);
  const db = getDb();

  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, input.order_id), eq(orders.userId, user.id)))
    .limit(1);

  if (!order) {
    throw new AppError(
      "NOT_FOUND",
      `Order ${input.order_id} was not found.`,
      "Verify the order_id belongs to your account.",
    );
  }

  const now = new Date();
  const transitions = getPendingTransitions(order.status, order.placedAt, now);
  let latestStatus = order.status;

  if (transitions.length > 0) {
    latestStatus = transitions[transitions.length - 1]!.status;
    await db
      .update(orders)
      .set({ status: latestStatus })
      .where(and(eq(orders.id, order.id), eq(orders.userId, user.id)));
    for (const tr of transitions) {
      await db.insert(orderEvents).values({
        id: `oe_${randomUUID()}`,
        orderId: order.id,
        status: tr.status,
        at: tr.at,
      });
    }
  }

  const [restaurant] = await db
    .select({ id: restaurants.id, name: restaurants.name })
    .from(restaurants)
    .where(eq(restaurants.id, order.restaurantId))
    .limit(1);

  const events = await db
    .select({ status: orderEvents.status, at: orderEvents.at })
    .from(orderEvents)
    .where(eq(orderEvents.orderId, order.id))
    .orderBy(asc(orderEvents.at));

  const remainingEta = computeRemainingEtaMinutes(
    latestStatus,
    order.placedAt,
    order.etaMinutes,
    now,
  );

  return {
    order_id: order.id,
    status: latestStatus,
    restaurant: {
      id: order.restaurantId,
      name: restaurant?.name ?? order.restaurantId,
    },
    items: order.items,
    subtotal: order.subtotal,
    total: order.total,
    address_text: order.addressText,
    eta_minutes: order.etaMinutes,
    remaining_eta_minutes: remainingEta,
    placed_at: order.placedAt.toISOString(),
    cancelled_at: order.cancelledAt?.toISOString() ?? null,
    history: events.map((e) => ({ status: e.status, at: e.at.toISOString() })),
    events: events.map((e) => ({ status: e.status, at: e.at.toISOString() })),
  };
}

export async function advanceOpenOrders() {
  const db = getDb();
  const openOrders = await db
    .select()
    .from(orders)
    .where(notInArray(orders.status, ["DELIVERED", "CANCELLED"]));

  const now = new Date();
  let advancedCount = 0;

  for (const order of openOrders) {
    const transitions = getPendingTransitions(order.status, order.placedAt, now);
    if (transitions.length === 0) continue;
    const latest = transitions[transitions.length - 1]!.status;
    await db
      .update(orders)
      .set({ status: latest })
      .where(and(eq(orders.id, order.id), eq(orders.userId, order.userId)));
    for (const tr of transitions) {
      await db.insert(orderEvents).values({
        id: `oe_${randomUUID()}`,
        orderId: order.id,
        status: tr.status,
        at: tr.at,
      });
    }
    advancedCount += 1;
  }

  return { checked: openOrders.length, advanced: advancedCount };
}

export async function cancelOrder(user: UserPolicyProfile, rawInput: unknown) {
  const input = OrderIdInputSchema.parse(rawInput);
  const db = getDb();

  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, input.order_id), eq(orders.userId, user.id)))
    .limit(1);

  if (!order) {
    throw new AppError(
      "NOT_FOUND",
      `Order ${input.order_id} was not found.`,
      "Verify the order_id belongs to your account.",
    );
  }

  const currentStatus = simulateOrderStatus(order.status, order.placedAt);
  assertOrderCancellable(currentStatus);

  const now = new Date();
  await db
    .update(orders)
    .set({ status: "CANCELLED", cancelledAt: now })
    .where(and(eq(orders.id, order.id), eq(orders.userId, user.id)));
  await db.insert(orderEvents).values({
    id: `oe_${randomUUID()}`,
    orderId: order.id,
    status: "CANCELLED",
    at: now,
  });

  return {
    order_id: order.id,
    status: "CANCELLED" as const,
    cancelled_at: now.toISOString(),
  };
}

export async function listOrders(user: UserPolicyProfile) {
  const db = getDb();
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.placedAt))
    .limit(20);

  return rows.map((o) => ({
    order_id: o.id,
    status: simulateOrderStatus(o.status, o.placedAt),
    restaurant_id: o.restaurantId,
    subtotal: o.subtotal,
    total: o.total,
    address_text: o.addressText,
    eta_minutes: o.etaMinutes,
    placed_at: o.placedAt.toISOString(),
  }));
}
