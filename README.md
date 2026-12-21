# Twiggy Genie — Order Food From Any AI Assistant, Over MCP

Twiggy Genie is a full-stack food-ordering platform exposing a **commerce backend**, a **remote Streamable HTTP MCP server (`/mcp`)**, and **Genie**, a dark-mode streaming web agent that uses the exact same MCP tools. Every safety rule (allergens, diet, closed restaurants, ₹2,000 high-value acknowledgment, confirmation IDs, and prompt-injection resistance) is enforced in deterministic server-side code.

**Live URL:** `https://<your-vercel-app>.vercel.app` *(set after Vercel deploy)*  
**Demo Login:** `demo@twiggy.local` / `TwiggyDemo123!` (`veg`, allergen `peanut`, `Bengaluru`, budget `₹500`)

## Get a Test Token (Automated Grading & MCP Clients)

```bash
curl -X POST https://<your-vercel-app>.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Response (`201`):
```json
{ "token": "tg_..." }
```

Use `Authorization: Bearer <token>` on `/mcp` and all authenticated `/api/*` endpoints.

## Quickstart (Local)

```bash
pnpm install
cp .env.example .env          # add DATABASE_URL, SESSION_SECRET, GOOGLE_GENERATIVE_AI_API_KEY
pnpm db:push
pnpm seed
pnpm typecheck && pnpm test
pnpm dev
```

## Environment Variables

| Variable | Required | Purpose |
| --- | :---: | --- |
| `DATABASE_URL` | Yes | Neon Postgres connection string |
| `SESSION_SECRET` | Yes | Random secret for session signing |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Yes* | Primary LLM key (Gemini) |
| `GROQ_API_KEY` | No | Fallback LLM provider |
| `OPENROUTER_API_KEY` | No | Secondary fallback LLM provider |
| `GENIE_MODEL` | No | Defaults to `gemini-2.5-flash` |
| `SIM_SPEED` | No | Order simulator speed multiplier (default `1`; use `100` for fast demos) |
| `CRON_SECRET` | No | Optional bearer secret for `/api/cron/advance-orders` |
| `EVAL_BASE_URL` | No | Target URL for `pnpm eval` |

## Connect MCP Clients

### MCP Inspector
```bash
npx @modelcontextprotocol/inspector
```
- Transport: **Streamable HTTP**
- URL: `https://<your-vercel-app>.vercel.app/mcp`
- Header: `Authorization: Bearer <token>`

### Cursor (`~/.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://<your-vercel-app>.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer <token>"
      }
    }
  }
}
```

### Claude Desktop (`mcp-remote`)
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "npx",
      "args": [
        "mcp-remote",
        "https://<your-vercel-app>.vercel.app/mcp",
        "--header",
        "Authorization: Bearer <token>"
      ]
    }
  }
}
```

## MCP Tools (`/mcp`)

| Tool | Read-Only | Destructive | Idempotent | Purpose |
| --- | :---: | :---: | :---: | --- |
| `search_restaurants` | Yes | No | Yes | Dish-level search grouped by restaurant; profile diet/allergens always applied |
| `get_menu` | Yes | No | Yes | Menu by `restaurant_id`; unsafe dishes hidden unless `include_unsafe: true` |
| `add_to_cart` | No | No | No | Upsert `{ dish_id, quantity (0..20), mode: 'set'\|'add', clear_existing? }` |
| `view_cart` | Yes | No | Yes | Cart items, `subtotal === total` (no fees), ETA, and warnings |
| `preview_order` | No | No | No | Re-validates policy and issues single-use 5-min `confirmation_id` |
| `place_order` | No | Yes | Yes | Irreversible; requires valid `confirmation_id` and `acknowledge_high_value` above ₹2,000 |
| `track_order` | Yes | No | Yes | Current status, event history, and remaining ETA |
| `cancel_order` | No | Yes | Yes | Allowed only in `PLACED` or `ACCEPTED`; else `CANNOT_CANCEL` |

## Verification & Evals

```bash
pnpm typecheck                  # TypeScript strict
pnpm test                       # 8 files, 78 tests (incl. 84,000-case property & adversarial MCP suites)
pnpm mcp:smoke                  # Official SDK client E2E smoke test
pnpm eval -- --include-custom   # State-scored 3-run eval -> evals/results/latest.{json,md}
```

### Eval Results (`evals/results/latest.md`)
*(Run `EVAL_BASE_URL=https://<your-vercel-app>.vercel.app pnpm eval -- --include-custom` after deploying with Neon + LLM keys, then paste the generated table verbatim here including any honest failures.)*

## Limitations & Next Steps
- Rate limiting is currently in-memory per instance; move to Upstash Redis for multi-region serverless consistency.
- Groq and OpenRouter fallback slots in `src/agent/models.ts` are structured for env fallback; wire dedicated OpenAI-compatible SDK clients for full live failover.
- Add group ordering via share links and Web Speech voice ordering as bonus features.
