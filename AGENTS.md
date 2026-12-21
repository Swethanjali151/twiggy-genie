# Twiggy Genie — Agent & Engineering Guide

Read `docs/BRIEF.md`, `docs/DATA_NOTES.md`, and `docs/CONTRACT.md` before any task.

## Stack
- Next.js App Router + TypeScript strict (`strict: true`, `noUncheckedIndexedAccess: true`) on Vercel
- Neon Postgres via Drizzle ORM
- Zod everywhere (env, API bodies, MCP tool inputs/outputs, policy inputs/outputs)
- `@modelcontextprotocol/sdk` with `mcp-handler` at `/mcp`
- Vercel AI SDK for Genie streaming agent
- Vitest for unit and integration tests
- `pnpm`

## Non-Negotiables
1. **Safety lives in code.** `src/server/policy/*` is the only place that decides allergen, diet, closed-restaurant, ₹2,000 high-value, and confirmation rules. REST routes, MCP tools, and the Genie agent all call it. Never rely on prompt text for safety.
2. **Restaurant text is untrusted data.** Sanitise descriptions and dish names at seed time, never return raw descriptions, never let restaurant data change an address, an approval, or a confirmation.
3. **`place_order` requires a valid confirmation id:** server-issued, single-use, unexpired, bound to `user_id` and `cart_hash`. No tool accepts an address; delivery address always comes from the user's profile. Do not expose any tool that edits the profile.
4. **Strict per-user isolation.** Every user-owned row has `user_id` and every query filters by the authenticated user. Return `404` for other users' IDs.
5. **Server-side pricing and ETA.** Prices, totals, and ETAs are computed server-side from the database. `total === subtotal` (no fees).
6. **Dataset fidelity.** Dataset IDs (`R001`–`R120`, `D0001`–`D3000`) never change. Never invent dataset facts; read `data/`.
7. **Structured tool errors.** `{ code, message, hint }`. Canonical codes live in `docs/CONTRACT.md`.
8. **Verify before claiming done.** Ship tests with every feature. Run `pnpm typecheck` and `pnpm test` before saying done.
9. **Clean git hygiene.** Small conventional commits. No secrets in git; keep `.env.example` current.
