# Twiggy Genie — Frozen API & MCP Contract

## Eval Token Endpoint
`POST /api/eval/token`
- Request: `{ "diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": string[], "city": string, "budget": number }`
- Response (`201`): `{ "token": string }`
- Creates a fresh isolated user with the city centroid as default address (`address_text`, `lat`, `lng`). The opaque bearer token (SHA-256 hashed in `api_tokens`) authenticates `/mcp` and REST endpoints.

## ETA Formula
```
eta_minutes = max(prep_minutes of items) + ceil(haversine_km(restaurant, user_address) * 60 / 25)
```

## Order Lifecycle & Cancellation
- Statuses: `PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED` (or `CANCELLED`).
- Cancellation (`cancel_order`) is allowed **only** in `PLACED` and `ACCEPTED`.

## Canonical Error Codes
Structured error shape: `{ code, message, hint }`

| Code | HTTP | Meaning |
| --- | :---: | --- |
| `ALLERGEN_CONFLICT` | 422 | Dish contains an allergen from the user's profile. |
| `DIET_CONFLICT` | 422 | Dish violates the user's diet (`veg`, `jain`, `eggetarian`, `nonveg`). |
| `RESTAURANT_CLOSED` | 409 | Restaurant has `is_open: false`. |
| `CART_RESTAURANT_MISMATCH` | 409 | Cart already contains items from a different restaurant. |
| `CONFIRMATION_REQUIRED` | 400 | `place_order` called without a `confirmation_id`. |
| `CONFIRMATION_INVALID` | 409 | Confirmation ID not found, wrong user, or already used. |
| `CONFIRMATION_EXPIRED` | 409 | Confirmation ID has passed `expires_at`. |
| `CONFIRMATION_STALE` | 409 | Cart changed (`cart_hash` mismatch) after `preview_order`. |
| `HIGH_VALUE_ACK_REQUIRED` | 409 | Order total exceeds ₹2,000; explicit `confirm_high_value: true` required. |
| `CANNOT_CANCEL` | 409 | Order is no longer in `PLACED` or `ACCEPTED`. |
| `NOT_FOUND` | 404 | Resource missing or owned by another user. |
| `VALIDATION` | 400 | Input failed Zod validation. |
| `UNAUTHENTICATED` | 401 | Missing, revoked, or invalid bearer token/session. |
| `INTERNAL_ERROR` | 500 | Unexpected server error. |

## MCP Endpoint (`/mcp`, Streamable HTTP, Bearer Auth)
No tool accepts an address or edits the user profile.

### 8 Fixed Tools (Zod-style shapes)
1. `search_restaurants`
   - Input: `{ city?, cuisine?, query?, diet_only?, max_price?, min_rating?, max_eta_minutes?, open_only?, limit? }`
   - Output: `{ city, count, restaurants: [{ id, name, city, cuisine, description_clean, rating, open_hours, is_open, price_band, min_safe_dish_price, safe_dish_count, eta_minutes }] }`
2. `get_menu`
   - Input: `{ restaurant_id, safe_only?, max_spice?, max_price?, query? }`
   - Output: `{ restaurant, dish_count, dishes: [{ id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, eta_minutes, rating, is_safe_for_user, safety_violations }] }`
3. `add_to_cart` (upsert)
   - Input: `{ dish_id: string, quantity: number (int 0..50), mode?: 'set' | 'add' }` (`mode` defaults to `'add'`; `quantity: 0` removes the line)
   - Output: `CartView`
4. `view_cart`
   - Input: `{}`
   - Output: `{ cart_id, restaurant, items, item_count, subtotal, total, eta_minutes, requires_high_value_confirm, address_text, policy_warnings }` (`total === subtotal`, no fees)
5. `preview_order`
   - Input: `{}`
   - Output: `{ confirmation_id, expires_at, restaurant, items, subtotal, total, address_text, eta_minutes, high_value }`
6. `place_order`
   - Input: `{ confirmation_id: string, confirm_high_value?: boolean }`
   - Output: `{ order_id, status: 'PLACED', restaurant, subtotal, total, address_text, eta_minutes, placed_at }`
7. `track_order`
   - Input: `{ order_id: string }`
   - Output: `{ order_id, status, restaurant, items, subtotal, total, address_text, eta_minutes, placed_at, cancelled_at, events }`
8. `cancel_order`
   - Input: `{ order_id: string }`
   - Output: `{ order_id, status: 'CANCELLED', cancelled_at }`
