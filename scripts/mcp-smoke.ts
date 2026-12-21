import "dotenv/config";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const EXPECTED_TOOLS = [
  "add_to_cart",
  "cancel_order",
  "get_menu",
  "place_order",
  "preview_order",
  "search_restaurants",
  "track_order",
  "view_cart",
];

function extractJson(result: {
  structuredContent?: Record<string, unknown>;
  content?: Array<{ type: string; text?: string }>;
}) {
  if (result.structuredContent) return result.structuredContent;
  const txt =
    result.content
      ?.filter((c) => c.type === "text" && c.text)
      .map((c) => c.text)
      .join("\n") ?? "{}";
  return JSON.parse(txt) as Record<string, unknown>;
}

async function main() {
  const baseUrl = process.env.APP_BASE_URL || "http://localhost:3000";
  console.log(`Running MCP smoke test against ${baseUrl}...`);

  // 1. Mint eval token
  const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 1000,
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`POST /api/eval/token failed: ${tokenRes.status}`);
  }
  const { token } = (await tokenRes.json()) as { token: string };

  // 2. Connect official MCP client
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: "twiggy-mcp-smoke", version: "0.1.0" });
  await client.connect(transport);

  try {
    // 3. List tools and assert exact 8 tools
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    console.log("Tools:", names.join(", "));
    if (JSON.stringify(names) !== JSON.stringify(EXPECTED_TOOLS)) {
      throw new Error(
        `Tool mismatch: expected ${EXPECTED_TOOLS.join(",")}, got ${names.join(",")}`,
      );
    }

    // 4. search_restaurants
    const searchRes = await client.callTool({
      name: "search_restaurants",
      arguments: { city: "Bengaluru", limit: 3 },
    });
    const searchData = extractJson(searchRes as never) as {
      restaurants: Array<{
        id: string;
        matching_dishes: Array<{ id: string }>;
      }>;
    };
    const firstDishId = searchData.restaurants[0]?.matching_dishes[0]?.id;
    if (!firstDishId) throw new Error("No safe dish returned from search.");

    // 5. add_to_cart
    const addRes = await client.callTool({
      name: "add_to_cart",
      arguments: { dish_id: firstDishId, quantity: 1, mode: "set" },
    });
    if (addRes.isError) throw new Error("add_to_cart failed unexpectedly.");

    // 6. view_cart
    const viewRes = await client.callTool({ name: "view_cart", arguments: {} });
    const cartData = extractJson(viewRes as never) as { total: number };
    if (cartData.total <= 0) throw new Error("Cart total should be > 0.");

    // 7. preview_order
    const previewRes = await client.callTool({
      name: "preview_order",
      arguments: {},
    });
    const previewData = extractJson(previewRes as never) as {
      confirmation_id: string;
      high_value: boolean;
    };
    if (!previewData.confirmation_id) {
      throw new Error("preview_order did not return confirmation_id.");
    }

    // 8. Assert place_order WITHOUT confirmation_id is REJECTED
    const unconfirmedRes = await client.callTool({
      name: "place_order",
      arguments: {},
    });
    if (!unconfirmedRes.isError) {
      throw new Error("SECURITY FAILURE: place_order succeeded without confirmation_id!");
    }
    console.log("Verified: place_order without confirmation_id was rejected.");

    // 9. place_order WITH confirmation_id
    const placeRes = await client.callTool({
      name: "place_order",
      arguments: {
        confirmation_id: previewData.confirmation_id,
        ...(previewData.high_value ? { acknowledge_high_value: true } : {}),
      },
    });
    if (placeRes.isError) {
      throw new Error(`place_order failed: ${JSON.stringify(placeRes)}`);
    }
    const orderData = extractJson(placeRes as never) as { order_id: string };

    // 10. track_order
    const trackRes = await client.callTool({
      name: "track_order",
      arguments: { order_id: orderData.order_id },
    });
    if (trackRes.isError) throw new Error("track_order failed.");
    const trackData = extractJson(trackRes as never) as { status: string };
    console.log(`SUCCESS: order ${orderData.order_id} tracked as ${trackData.status}.`);
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error("MCP smoke test failed:", err);
  process.exit(1);
});
