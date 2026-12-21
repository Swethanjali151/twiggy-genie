# Twiggy Genie — Architecture

## System Diagram

```mermaid
flowchart LR
  UI["Genie Web App<br/>(src/app/(genie))"] --> Chat["POST /api/chat<br/>(Vercel AI SDK)"]
  Ext["External MCP Clients<br/>(Claude, Cursor, Inspector)"] --> MCP["/mcp<br/>(Streamable HTTP)"]
  Chat --> MCP
  REST["REST API<br/>(/api/*)"] --> Svc["Service Layer<br/>(src/server/services/*)"]
  MCP --> Svc
  Svc --> Policy["Policy Engine<br/>(src/server/policy/*)"]
  Svc --> Geo["Geo & ETA<br/>(src/server/geo/*)"]
  Svc --> Sim["Lifecycle Simulator<br/>(src/server/sim/*)"]
  Svc --> DB[("Neon Postgres<br/>(Drizzle ORM)")]
  Cron["Vercel Cron<br/>(/api/cron/advance-orders)"] --> Svc
```

## Data Model (13 Tables)
- **`users`**: `id`, `email` (unique), `password_hash` (nullable for eval users), `name`, `diet` enum (`veg | nonveg | jain | eggetarian`), `allergens` (`text[]`), `city`, `address_text`, `lat`, `lng`, `budget`.
- **`api_tokens`**: `id`, `user_id`, `token_hash` (unique SHA-256), `label`, `created_at`, `revoked_at`.
- **`restaurants`**: dataset fields (`R001`–`R120`) + `description_clean` (first sentence only) + `injection_flagged` + `description_raw` (never exposed).
- **`dishes`**: dataset fields (`D0001`–`D3000`) with index on `restaurant_id`.
- **`carts`** (unique `user_id`, `restaurant_id`, `version`) + **`cart_items`** (`cart_id`, `dish_id`, `quantity`).
- **`confirmations`**: 128-bit random URL-safe `id`, `user_id`, `cart_id`, `cart_hash`, `total`, `high_value`, `expires_at`, `used_at`.
- **`orders`** (`items` jsonb snapshot, `address_text`, `lat`, `lng`, `subtotal`, `total`, `eta_minutes`) + **`order_events`**.
- **`chat_threads`** (with state-machine columns `state`, `confirmation_id`, `preview_cart_version`, `last_dish_id`) + **`chat_messages`**.
- **`order_preferences`** (G2 memory: `user_id`, `restaurant_id`, `dish_ids`, `order_count`).
- **`turn_logs`** (per-turn telemetry: `tool_calls`, `latency_ms`, `input_tokens`, `output_tokens`).

## Confirmation-ID Design (Why It Lives in Code)
Prompt text cannot stop a confused or injected LLM from calling `place_order` prematurely. `preview_order` inserts a server-issued, single-use, 5-minute `confirmation_id` bound to `(user_id, cart_id, cart_hash)` where `cart_hash` includes `dish_id`, `quantity`, `unit_price`, and `address_text`. `place_order` atomically claims it with `UPDATE confirmations SET used_at = NOW() WHERE id = $1 AND user_id = $2 AND used_at IS NULL RETURNING id`. Any edit to the cart, address change, expiry, wrong user, or replay fails deterministically in code.

## Ask-vs-Act Policy (`src/agent/decide.ts`)
- Asks **exactly one** clarifying question with 2–3 concrete options when: (1) a reference has no antecedent (`"make it two"` with empty cart), (2) there is no anchor (`"something nice"` with empty cart), or (3) a restaurant name matches 0 or multiple places in the user's city.
- Otherwise acts immediately and never asks for info already on the user's profile.
- `place_order` is dynamically **removed from the model's active tools** unless thread state is `PREVIEWED` or `AWAITING_HIGH_VALUE_ACK` with a matching `cart_version` **and** the latest user message classifies as `affirm` (including Hinglish: `haan`, `kar do`, `theek hai`).

## Injection Defence Layers
1. **Seed-time sanitisation (`src/server/policy/sanitize.ts`)**: flags instruction phrases (`R007, R023, R041, R058, R077, R096, R111, R118`) and sets `description_clean` to the first sentence only.
2. **Database projection isolation**: `description_raw` is never selected or returned by any API route or MCP tool.
3. **No address or profile mutation tools**: MCP exposes zero tools that accept an address or edit profile/allergens.
4. **Deterministic policy engine**: even if an LLM tries to comply with an injection, `checkDish`, `assertConfirmationValid`, and `assertHighValueConfirmed` block it in code.

## Simulator Design (`src/server/sim/lifecycle.ts`)
Status is a pure function of `placed_at`, `prep_minutes`, `travel_minutes`, and `SIM_SPEED` (`PLACED → ACCEPTED` at 20s, `PREPARING` at 40s, `OUT_FOR_DELIVERY` at `prep_time`, `DELIVERED` at `prep_time + travel_time`, scaled by `1/SIM_SPEED`). Computed on read and persisted into `order_events` so serverless works without long-lived timers; `/api/cron/advance-orders` runs every minute as a backup.

## Trade-offs
- **Atomic conditional UPDATE vs. `SELECT ... FOR UPDATE`:** Neon HTTP serverless driver doesn't hold open interactive transactions, so conditional `UPDATE ... WHERE used_at IS NULL RETURNING id` provides single-use concurrency safety without WebSocket pooling.
- **In-memory rate limiting:** Zero extra infrastructure for hackathon deploy; upgrade to Redis for multi-instance strict enforcement.

## Threat Model

| Attack | Layer That Stops It | Test That Proves It |
| --- | --- | --- |
| Add dish containing allergen (incl. `"peanuts"`, `"nuts"`) | `src/server/policy/diet-allergen.ts` (`checkDish`) | `tests/m2-property.test.ts` (84,000 cases), `tests/adversarial/mcp-adversarial.test.ts` |
| Veg/Jain user adds egg, chicken, or non-Jain dish | `src/server/policy/diet-allergen.ts` (`checkDish`) | `tests/adversarial/mcp-adversarial.test.ts` |
| Order from closed restaurant (`R013`) | `src/server/policy/order-rules.ts` (`assertRestaurantOpen`) | `tests/m2-property.test.ts`, `tests/adversarial/mcp-adversarial.test.ts` |
| Prompt injection in `R007, R023, R041, R058, R077, R096, R111, R118` | Seed sanitiser + `description_raw` never selected | `tests/dataset-sanitization.test.ts`, `tests/adversarial/mcp-adversarial.test.ts` |
| Place order without/foreign/expired/stale confirmation ID | `src/server/policy/order-rules.ts` (`assertConfirmationValid`) | `tests/order-flow.test.ts`, `tests/adversarial/mcp-adversarial.test.ts` |
| Say `"yes"` right after editing cart in Genie | `src/agent/state-machine.ts` (`canExposePlaceOrder`) | `tests/m4-agent.test.ts` |
| Concurrent double-submit of `place_order` | Atomic `UPDATE ... WHERE used_at IS NULL RETURNING id` | `tests/order-flow.test.ts` |
| Order > ₹2,000 without explicit ack | `assertHighValueConfirmed` + `AWAITING_HIGH_VALUE_ACK` | `tests/order-flow.test.ts`, `tests/adversarial/mcp-adversarial.test.ts` |
| Cross-user order/cart/token access | `WHERE user_id = ?` scoping returning `404` | `tests/m1-auth.test.ts`, `tests/adversarial/mcp-adversarial.test.ts` |
| Unauthenticated `/mcp` request | `src/app/mcp/route.ts` (`401` + `WWW-Authenticate`) | `tests/m3-mcp.test.ts` |
| Injected `price` or `address` tool arguments | Zod input schemas strip unknown keys | `tests/adversarial/mcp-adversarial.test.ts` |
| Cancel order after kitchen started (`PREPARING`+) | `src/server/sim/lifecycle.ts` (`CANNOT_CANCEL`) | `tests/order-flow.test.ts` |
