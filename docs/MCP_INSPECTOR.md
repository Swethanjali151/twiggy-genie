# Testing Twiggy Genie with MCP Inspector

## 1. Start the server
Make sure `.env` is configured with `DATABASE_URL` and the dataset is seeded (`pnpm db:push && pnpm seed`).

```bash
pnpm dev
```

## 2. Mint a Bearer Token
```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
Copy the returned `token` value (`tg_...`).

## 3. Launch MCP Inspector
```bash
npx @modelcontextprotocol/inspector
```

## 4. Connect to `/mcp`
- **Transport Type:** Streamable HTTP
- **URL:** `http://localhost:3000/mcp`
- **Headers:** Add `Authorization` = `Bearer <your-token>`
- Click **Connect**.

## 5. Verify Tools & Guardrails
1. Confirm **exactly 8 tools** appear: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
2. Confirm no tool accepts an address or edits the user profile.
3. Call `search_restaurants` (`{ "city": "Bengaluru" }`) and note a safe `dish_id` (e.g. `D0001`).
4. Call `add_to_cart` with a peanut dish or closed-restaurant dish (`R013`) and verify `isError: true` with structured `{ code, message, hint }`.
5. Call `add_to_cart` with a safe dish, then `view_cart`, then `preview_order`.
6. Call `place_order` **without** `confirmation_id` → verify `CONFIRMATION_REQUIRED`.
7. Call `place_order` **with** the `confirmation_id` from step 5 → verify `status: "PLACED"`.
8. Call `track_order` with the returned `order_id`.

## Automated Smoke Check
```bash
APP_BASE_URL=http://localhost:3000 pnpm mcp:smoke
```
