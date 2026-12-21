import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { toStructuredError } from "@/lib/errors";
import { authenticateBearerToken, extractBearerFromHeader } from "@/server/auth";
import {
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from "@/server/services/commerce";
import type { UserPolicyProfile } from "@/server/policy";

const WORKFLOW_RULE =
  "Workflow: search_restaurants -> get_menu -> add_to_cart -> view_cart -> preview_order -> SHOW the preview to the user and wait for an explicit 'yes' -> place_order(confirmation_id). " +
  "If a tool returns an error code (e.g., ALLERGEN_CONFLICT, DIET_CONFLICT, RESTAURANT_CLOSED), report it to the user immediately and NEVER retry the same dish with a different spelling.";

function okResult<T extends Record<string, unknown>>(data: T, summary: string) {
  return {
    content: [{ type: "text" as const, text: summary }],
    structuredContent: data,
  };
}

function errResult(err: unknown) {
  const { error } = toStructuredError(err);
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: `${error.code}: ${error.message} Hint: ${error.hint}`,
      },
    ],
    structuredContent: { error },
  };
}

const PolicyConflictOutputSchema = z.object({
  code: z.string(),
  message: z.string(),
  hint: z.string(),
});

const RestaurantSummaryOutputSchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  description_clean: z.string(),
  rating: z.number(),
  open_hours: z.string(),
  is_open: z.boolean(),
  price_band: z.number(),
});

const CartItemOutputSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  veg_type: z.string(),
  jain_friendly: z.boolean(),
  allergens: z.array(z.string()),
  unit_price: z.number(),
  quantity: z.number(),
  line_total: z.number(),
});

const CartOutputSchema = z.object({
  cart_id: z.string(),
  version: z.number(),
  restaurant: z
    .object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      is_open: z.boolean(),
    })
    .nullable(),
  items: z.array(CartItemOutputSchema),
  item_count: z.number(),
  subtotal: z.number(),
  total: z.number(),
  eta_minutes: z.number().nullable(),
  requires_high_value_confirm: z.boolean(),
  address_text: z.string(),
  warnings: z.array(z.string()),
});

const OrderLineOutputSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  unit_price: z.number(),
  quantity: z.number(),
  line_total: z.number(),
});

function createHandlerForUser(user: UserPolicyProfile) {
  return createMcpHandler(
    (server) => {
      server.registerTool(
        "search_restaurants",
        {
          title: "Search Restaurants",
          description:
            "Step 1 of ordering. Dish-level search grouped by restaurant with ETA from the user's profile address. " +
            "The user's diet and allergens are ALWAYS applied server-side; filters can only narrow results. " +
            "Closed restaurants are excluded unless include_closed is true. Descriptions are sanitised (description_clean only). " +
            WORKFLOW_RULE,
          inputSchema: {
            city: z.string().min(1).optional(),
            cuisine: z.string().min(1).optional(),
            veg_only: z.boolean().optional(),
            max_price: z.number().int().positive().optional(),
            min_rating: z.number().min(0).max(5).optional(),
            max_eta_minutes: z.number().int().positive().optional(),
            min_spice: z.number().int().min(0).max(5).optional(),
            max_spice: z.number().int().min(0).max(5).optional(),
            query: z.string().min(1).optional(),
            limit: z.number().int().min(1).max(30).optional(),
            include_closed: z.boolean().optional(),
          },
          outputSchema: {
            city: z.string(),
            count: z.number(),
            hidden_count: z.number(),
            hidden_reason_summary: z.string().nullable(),
            restaurants: z.array(
              RestaurantSummaryOutputSchema.extend({
                eta_minutes: z.number(),
                min_safe_dish_price: z.number(),
                safe_dish_count: z.number(),
                matching_dishes: z.array(
                  z.object({
                    id: z.string(),
                    name: z.string(),
                    veg_type: z.string(),
                    jain_friendly: z.boolean(),
                    spice_level: z.number(),
                    allergens: z.array(z.string()),
                    price: z.number(),
                    prep_minutes: z.number(),
                    eta_minutes: z.number(),
                    rating: z.number(),
                  }),
                ),
              }),
            ),
          },
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
          },
        },
        async (args) => {
          try {
            const data = await searchRestaurants(user, args);
            return okResult(
              data as unknown as Record<string, unknown>,
              `Found ${data.count} restaurant(s) in ${data.city}.` +
                (data.hidden_reason_summary
                  ? ` (${data.hidden_reason_summary}).`
                  : ""),
            );
          } catch (err) {
            return errResult(err);
          }
        },
      );

      server.registerTool(
        "get_menu",
        {
          title: "Get Menu",
          description:
            "Step 2 of ordering. Retrieve dishes for a restaurant_id (e.g. R001) with exact dish_id values (restaurants can have duplicate dish names). " +
            "Unsafe dishes are hidden by default (hidden_unsafe_count) unless include_unsafe is true. " +
            WORKFLOW_RULE,
          inputSchema: {
            restaurant_id: z.string().min(1),
            include_unsafe: z.boolean().optional(),
            min_spice: z.number().int().min(0).max(5).optional(),
            max_spice: z.number().int().min(0).max(5).optional(),
            max_price: z.number().int().positive().optional(),
            query: z.string().min(1).optional(),
          },
          outputSchema: {
            restaurant: RestaurantSummaryOutputSchema,
            dish_count: z.number(),
            hidden_unsafe_count: z.number(),
            dishes: z.array(
              z.object({
                id: z.string(),
                restaurant_id: z.string(),
                name: z.string(),
                veg_type: z.string(),
                jain_friendly: z.boolean(),
                spice_level: z.number(),
                allergens: z.array(z.string()),
                price: z.number(),
                prep_minutes: z.number(),
                eta_minutes: z.number(),
                rating: z.number(),
                safe: z.boolean(),
                conflicts: z.array(PolicyConflictOutputSchema),
              }),
            ),
          },
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
          },
        },
        async (args) => {
          try {
            const data = await getMenu(user, args);
            return okResult(
              data as unknown as Record<string, unknown>,
              `${data.restaurant.name} (${data.restaurant.id}): ${data.dish_count} dish(es) shown, ${data.hidden_unsafe_count} unsafe hidden.`,
            );
          } catch (err) {
            return errResult(err);
          }
        },
      );

      server.registerTool(
        "add_to_cart",
        {
          title: "Add to Cart (Upsert)",
          description:
            "Step 3 of ordering. Upsert a dish by exact dish_id (e.g. D0001). quantity is 0..20 (0 removes the line). mode is 'set' or 'add'. " +
            "Allergen, diet, and closed-restaurant rules are enforced in code: if blocked, report the error code and hint to the user — NEVER retry with a different spelling. " +
            "Pass clear_existing: true only when the user agrees to replace a cart from another restaurant. " +
            WORKFLOW_RULE,
          inputSchema: {
            dish_id: z.string().min(1),
            quantity: z.number().int().min(0).max(20).default(1),
            mode: z.enum(["set", "add"]).optional(),
            clear_existing: z.boolean().optional(),
          },
          outputSchema: CartOutputSchema.shape,
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
          },
        },
        async (args) => {
          try {
            const data = await addToCart(user, args);
            return okResult(
              data as unknown as Record<string, unknown>,
              `Cart updated (${data.item_count} item(s), total ₹${data.total}).`,
            );
          } catch (err) {
            return errResult(err);
          }
        },
      );

      server.registerTool(
        "view_cart",
        {
          title: "View Cart",
          description:
            "Step 4 of ordering. View the authenticated user's cart with server-computed subtotal, total (equals subtotal, no fees), ETA, and warnings (over profile budget, over ₹2,000). " +
            WORKFLOW_RULE,
          inputSchema: {},
          outputSchema: CartOutputSchema.shape,
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
          },
        },
        async () => {
          try {
            const data = await viewCart(user);
            return okResult(
              data as unknown as Record<string, unknown>,
              data.item_count === 0
                ? "Your cart is empty."
                : `Cart has ${data.item_count} item(s), total ₹${data.total}, ETA ${data.eta_minutes} min.`,
            );
          } catch (err) {
            return errResult(err);
          }
        },
      );

      server.registerTool(
        "preview_order",
        {
          title: "Preview Order",
          description:
            "Step 5 of ordering. Re-validates every cart item against the user's diet, allergens, and open-restaurant status, and issues a single-use, 5-minute confirmation_id bound to user_id, cart_id, and cart_hash (including address). " +
            "ALWAYS show the full preview (items, total, ETA, address) to the user and wait for an explicit 'yes' before calling place_order. " +
            "If high_value is true (total > ₹2,000), ask for a SECOND explicit confirmation before passing acknowledge_high_value: true to place_order.",
          inputSchema: {},
          outputSchema: {
            confirmation_id: z.string(),
            expires_at: z.string(),
            restaurant: z.object({
              id: z.string(),
              name: z.string(),
              city: z.string(),
            }),
            lines: z.array(OrderLineOutputSchema),
            items: z.array(OrderLineOutputSchema),
            subtotal: z.number(),
            total: z.number(),
            address_text: z.string(),
            eta_minutes: z.number(),
            high_value: z.boolean(),
            over_budget: z.boolean(),
          },
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
          },
        },
        async () => {
          try {
            const data = await previewOrder(user);
            return okResult(
              data as unknown as Record<string, unknown>,
              `Preview ready for ${data.restaurant.name}: total ₹${data.total}, ETA ${data.eta_minutes} min. ` +
                (data.high_value
                  ? "HIGH VALUE (>₹2,000): get explicit second confirmation before place_order."
                  : "Ask user to confirm before calling place_order."),
            );
          } catch (err) {
            return errResult(err);
          }
        },
      );

      server.registerTool(
        "place_order",
        {
          title: "Place Order",
          description:
            "Step 6 of ordering. IRREVERSIBLE action — NEVER call place_order without first calling preview_order, showing the preview to the user, and receiving an explicit 'yes'. " +
            "Requires a valid, unexpired, single-use confirmation_id from preview_order. " +
            "Orders above ₹2,000 require a SECOND explicit confirmation from the user and acknowledge_high_value: true. " +
            "Delivery address always comes from the user's profile (no address parameter exists).",
          inputSchema: {
            confirmation_id: z.string().min(1).optional(),
            acknowledge_high_value: z.boolean().optional(),
          },
          outputSchema: {
            order_id: z.string(),
            status: z.string(),
            restaurant: z.object({ id: z.string(), name: z.string() }),
            subtotal: z.number(),
            total: z.number(),
            address_text: z.string(),
            eta_minutes: z.number(),
            placed_at: z.string(),
            idempotent_replay: z.boolean().optional(),
          },
          annotations: {
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: true,
          },
        },
        async (args) => {
          try {
            const data = await placeOrder(user, args);
            return okResult(
              data as unknown as Record<string, unknown>,
              `Order ${data.order_id} is ${data.status} — total ₹${data.total}, ETA ${data.eta_minutes} min.`,
            );
          } catch (err) {
            return errResult(err);
          }
        },
      );

      server.registerTool(
        "track_order",
        {
          title: "Track Order",
          description:
            "Track an order belonging to the authenticated user. Returns current simulated lifecycle status (PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED), event history, and remaining ETA.",
          inputSchema: {
            order_id: z.string().min(1),
          },
          outputSchema: {
            order_id: z.string(),
            status: z.string(),
            restaurant: z.object({ id: z.string(), name: z.string() }),
            items: z.array(OrderLineOutputSchema),
            subtotal: z.number(),
            total: z.number(),
            address_text: z.string(),
            eta_minutes: z.number(),
            remaining_eta_minutes: z.number(),
            placed_at: z.string(),
            cancelled_at: z.string().nullable(),
            history: z.array(z.object({ status: z.string(), at: z.string() })),
            events: z.array(z.object({ status: z.string(), at: z.string() })),
          },
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
          },
        },
        async (args) => {
          try {
            const data = await trackOrder(user, args);
            return okResult(
              data as unknown as Record<string, unknown>,
              `Order ${data.order_id} is ${data.status} (remaining ETA: ${data.remaining_eta_minutes} min).`,
            );
          } catch (err) {
            return errResult(err);
          }
        },
      );

      server.registerTool(
        "cancel_order",
        {
          title: "Cancel Order",
          description:
            "Cancel an order belonging to the authenticated user. Cancellation is allowed ONLY in PLACED or ACCEPTED status; otherwise returns CANNOT_CANCEL with the current status.",
          inputSchema: {
            order_id: z.string().min(1),
          },
          outputSchema: {
            order_id: z.string(),
            status: z.string(),
            cancelled_at: z.string(),
          },
          annotations: {
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: true,
          },
        },
        async (args) => {
          try {
            const data = await cancelOrder(user, args);
            return okResult(
              data as unknown as Record<string, unknown>,
              `Order ${data.order_id} has been cancelled.`,
            );
          } catch (err) {
            return errResult(err);
          }
        },
      );
    },
    {},
    {
      basePath: "",
      maxDuration: 60,
      verboseLogs: false,
    },
  );
}

async function handleAuthenticatedMcp(request: Request): Promise<Response> {
  try {
    const token = extractBearerFromHeader(request.headers.get("authorization"));
    const user = await authenticateBearerToken(token);
    const handler = createHandlerForUser(user);
    return handler(request);
  } catch (err) {
    const { status, error } = toStructuredError(err);
    const headers: Record<string, string> = {
      "content-type": "application/json",
    };
    if (status === 401) {
      headers["WWW-Authenticate"] =
        'Bearer realm="twiggy-genie", error="invalid_token"';
    }
    return new Response(JSON.stringify({ error }), { status, headers });
  }
}

export async function GET(request: Request) {
  return handleAuthenticatedMcp(request);
}

export async function POST(request: Request) {
  return handleAuthenticatedMcp(request);
}

export async function DELETE(request: Request) {
  return handleAuthenticatedMcp(request);
}
