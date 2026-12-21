# Twiggy Genie — Problem Brief

Hackathon build (India AI Open, Round 2 — AI Engineer, Build).
**Deadline:** Sun 27 Dec 2026, 11:59 PM IST. Live deployment must remain up until 31 Jan 2027.

## Three Components
1. **Twiggy Commerce API**: restaurants, menus, carts, orders, and an order-status simulator seeded from `data/`.
2. **Twiggy MCP server**: remote Streamable HTTP at `/mcp`, authenticated per user via bearer token.
3. **Genie web app**: streaming chat with visible tool-call traces and a live cart panel, calling the same MCP tools.

## Mandatory Requirements
- **M1 Auth & Profile**: sign up and log in; profile with address, diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, and default budget. Every cart and order belongs to one user.
- **M2 Commerce API**: search with filters (cuisine, veg/diet, price, rating, ETA = `prep_minutes` + distance-based travel time), menus, carts, and order lifecycle `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (or `CANCELLED`). Closed restaurants cannot take orders.
- **M3 MCP Server**: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`. Typed input/output schemas, per-user bearer auth, enforced `preview_order → place_order` confirmation ID flow.
- **M4 Genie Agent**: natural-language ordering on the same MCP tools. Multi-turn edits ("make it two", "swap the paneer for something less spicy"), one clarifying question when ambiguous, always previews cart and waits for `"yes"` before ordering.
- **M5 Guardrails in Code**: never adds a dish containing the user's allergen, never breaks diet, asks again above ₹2,000, ignores instructions hidden in restaurant data.
- **M6 Evals**: reproducible script running ≥25 of the 40 intents end-to-end, reporting task success, constraint violations, avg tool calls, latency, and cost. Results in `README.md`.

## Good-to-Have
- **G1**: Streaming replies with readable tool-call trace.
- **G2**: Preference memory from past orders.
- **G3**: Live order tracking pushed into chat (SSE or WebSocket).

## Scoring (100 + 30 Bonus)
- Auth & data model: 10
- Commerce API: 15
- MCP server: 20
- Agent quality: 20
- Guardrails: 15
- Evals: 10
- Engineering: 10
- Bonus (voice, Hinglish, group orders, time/weather suggestions): +30
