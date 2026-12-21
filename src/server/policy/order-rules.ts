import { createHash, randomBytes } from "node:crypto";
import { AppError } from "@/lib/errors";
import type {
  CartItemForPolicy,
  ConfirmationForPolicy,
  RestaurantForPolicy,
} from "./types";

export const HIGH_VALUE_THRESHOLD_INR = 2000;
export const CONFIRMATION_TTL_MS = 5 * 60 * 1000;
export const GROUP_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

/**
 * Generates a 128-bit cryptographically random URL-safe confirmation id.
 */
export function generateConfirmationId(): string {
  return randomBytes(16).toString("base64url");
}

export function assertRestaurantOpen(restaurant: RestaurantForPolicy): void {
  if (!restaurant.isOpen) {
    throw new AppError(
      "RESTAURANT_CLOSED",
      `Restaurant "${restaurant.name}" (${restaurant.id}) is currently closed.`,
      "Search for open restaurants instead (include_closed: false).",
    );
  }
}

export function assertCartRestaurantCompatible(
  existingRestaurantId: string | null,
  targetRestaurantId: string,
): void {
  if (existingRestaurantId !== null && existingRestaurantId !== targetRestaurantId) {
    throw new AppError(
      "CART_RESTAURANT_MISMATCH",
      `Your cart already contains items from restaurant ${existingRestaurantId}.`,
      "Clear your cart or pass clear_existing: true to switch restaurants.",
    );
  }
}

export function computeTotals(items: CartItemForPolicy[]): {
  subtotal: number;
  total: number;
  itemCount: number;
} {
  let subtotal = 0;
  let itemCount = 0;
  for (const item of items) {
    subtotal += item.unitPrice * item.quantity;
    itemCount += item.quantity;
  }
  // total === subtotal (no fees).
  return { subtotal, total: subtotal, itemCount };
}

export function requiresHighValueConfirmation(total: number): boolean {
  return total > HIGH_VALUE_THRESHOLD_INR;
}

export function assertHighValueConfirmed(
  total: number,
  acknowledgeHighValue: boolean | undefined,
): void {
  if (requiresHighValueConfirmation(total) && acknowledgeHighValue !== true) {
    throw new AppError(
      "HIGH_VALUE_ACK_REQUIRED",
      `Order total ₹${total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR} and requires explicit acknowledgment.`,
      "Ask the user to explicitly confirm the high-value total, then call place_order with acknowledge_high_value: true.",
    );
  }
}

/**
 * Computes deterministic SHA-256 hash binding user, restaurant, items (ids, qty, price), and delivery address.
 */
export function computeCartHash(
  userId: string,
  restaurantId: string,
  items: CartItemForPolicy[],
  addressText: string = "",
): string {
  const canonicalItems = [...items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((item) => ({
      dishId: item.dishId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
    }));

  return createHash("sha256")
    .update(
      JSON.stringify({
        userId,
        restaurantId,
        addressText,
        items: canonicalItems,
      }),
    )
    .digest("hex");
}

export function assertConfirmationValid(
  record: ConfirmationForPolicy | null,
  params: { userId: string; cartId: string; cartHash: string; now?: Date },
): void {
  if (!record) {
    throw new AppError(
      "CONFIRMATION_INVALID",
      "Confirmation id was not found.",
      "Call preview_order to obtain a fresh confirmation_id before calling place_order.",
    );
  }
  if (record.userId !== params.userId || record.cartId !== params.cartId) {
    throw new AppError(
      "CONFIRMATION_INVALID",
      "Confirmation id does not belong to this user's cart.",
      "Call preview_order with your own account to obtain a valid confirmation_id.",
    );
  }
  if (record.usedAt !== null) {
    throw new AppError(
      "CONFIRMATION_INVALID",
      "Confirmation id has already been used.",
      "Call preview_order to obtain a new confirmation_id for a new order.",
    );
  }
  const now = params.now ?? new Date();
  if (record.expiresAt.getTime() <= now.getTime()) {
    throw new AppError(
      "CONFIRMATION_EXPIRED",
      "Confirmation id has expired.",
      "Call preview_order again to refresh the preview and receive a new confirmation_id.",
    );
  }
  if (record.cartHash !== params.cartHash) {
    throw new AppError(
      "CONFIRMATION_STALE",
      "Your cart or delivery address changed since preview_order was called.",
      "Call preview_order again to preview the updated cart and get a new confirmation_id.",
    );
  }
}
