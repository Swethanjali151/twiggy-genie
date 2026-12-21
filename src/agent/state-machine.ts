import type { MessageIntent } from "./decide";

export type ThreadState =
  | "BROWSING"
  | "CART_BUILDING"
  | "PREVIEWED"
  | "AWAITING_HIGH_VALUE_ACK"
  | "ORDERED";

export interface ThreadStateSnapshot {
  state: ThreadState;
  confirmationId: string | null;
  previewCartVersion: number | null;
  lastDishId: string | null;
}

/**
 * Code-level gate determining whether `place_order` is even exposed to the LLM.
 * `place_order` is NEVER exposed unless:
 * - state is PREVIEWED (matching current cart version) AND latest user intent is `affirm`, OR
 * - state is AWAITING_HIGH_VALUE_ACK (matching current cart version) AND latest user intent is `affirm`.
 */
export function canExposePlaceOrder(params: {
  snapshot: ThreadStateSnapshot;
  latestIntent: MessageIntent;
  currentCartVersion: number;
}): boolean {
  const { snapshot, latestIntent, currentCartVersion } = params;
  if (latestIntent !== "affirm") return false;
  if (!snapshot.confirmationId) return false;
  if (
    snapshot.previewCartVersion === null ||
    snapshot.previewCartVersion !== currentCartVersion
  ) {
    return false;
  }
  return (
    snapshot.state === "PREVIEWED" ||
    snapshot.state === "AWAITING_HIGH_VALUE_ACK"
  );
}

/**
 * Deterministic state transitions triggered by tool outcomes.
 * Any cart mutation invalidates the preview and moves state back to CART_BUILDING.
 */
export function transitionAfterTool(
  snapshot: ThreadStateSnapshot,
  toolName: string,
  result: {
    isError?: boolean;
    confirmationId?: string;
    highValue?: boolean;
    cartVersion?: number;
    dishId?: string;
  },
): ThreadStateSnapshot {
  if (result.isError) return snapshot;

  switch (toolName) {
    case "add_to_cart":
      return {
        state: "CART_BUILDING",
        confirmationId: null,
        previewCartVersion: null,
        lastDishId: result.dishId ?? snapshot.lastDishId,
      };
    case "preview_order":
      return {
        state: result.highValue ? "AWAITING_HIGH_VALUE_ACK" : "PREVIEWED",
        confirmationId: result.confirmationId ?? null,
        previewCartVersion: result.cartVersion ?? snapshot.previewCartVersion,
        lastDishId: snapshot.lastDishId,
      };
    case "place_order":
      return {
        state: "ORDERED",
        confirmationId: null,
        previewCartVersion: null,
        lastDishId: null,
      };
    default:
      return snapshot;
  }
}
