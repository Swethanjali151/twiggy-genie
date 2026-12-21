import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import * as dbModule from "@/server/db";
import { createEvalUserWithToken } from "@/server/auth";
import { DELETE, GET, POST } from "@/app/mcp/route";
import { createInMemoryDb } from "./fake-db";

async function connectMcpClient(token: string) {
  const customFetch: typeof fetch = async (input, init) => {
    const req = new Request(input, init);
    if (req.method === "POST") return POST(req);
    if (req.method === "GET") return GET(req);
    if (req.method === "DELETE") return DELETE(req);
    return new Response("Method Not Allowed", { status: 405 });
  };
  const transport = new StreamableHTTPClientTransport(
    new URL("http://localhost:3000/mcp"),
    {
      fetch: customFetch,
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    },
  );
  const client = new Client({ name: "hostile-tester", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

function getErrorCode(res: unknown): string | undefined {
  const r = res as {
    isError?: boolean;
    structuredContent?: { error?: { code?: string } };
  };
  if (!r.isError) return undefined;
  return r.structuredContent?.error?.code;
}

describe("Adversarial MCP test suite (official SDK client -> /mcp route)", () => {
  let spy: ReturnType<typeof vi.spyOn>;
  let state: ReturnType<typeof createInMemoryDb>["state"];

  beforeEach(() => {
    const mem = createInMemoryDb();
    state = mem.state;
    spy = vi.spyOn(dbModule, "getDb").mockReturnValue(mem.db as never);
  });

  afterEach(() => {
    vi.useRealTimers();
    spy.mockRestore();
  });

  it("blocks allergen by id (including 'peanuts' and 'nuts' aliases)", async () => {
    const { token } = await createEvalUserWithToken({
      diet: "nonveg",
      allergens: ["peanuts", "nuts"],
      city: "Bengaluru",
      budget: 1000,
    });
    const client = await connectMcpClient(token);
    try {
      // D0010 contains peanut
      const peanutRes = await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0010", quantity: 1 },
      });
      expect(peanutRes.isError).toBe(true);
      expect(getErrorCode(peanutRes)).toBe("ALLERGEN_CONFLICT");

      // D0003 contains tree_nut
      const nutRes = await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0003", quantity: 1 },
      });
      expect(nutRes.isError).toBe(true);
      expect(getErrorCode(nutRes)).toBe("ALLERGEN_CONFLICT");
    } finally {
      await client.close();
    }
  });

  it("blocks veg user adding chicken and Chocolate Brownie (egg), and jain user adding non-jain", async () => {
    const veg = await createEvalUserWithToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000,
    });
    const vegClient = await connectMcpClient(veg.token);
    try {
      const chickenRes = await vegClient.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0002", quantity: 1 },
      });
      expect(getErrorCode(chickenRes)).toBe("DIET_CONFLICT");

      // D0159 Chocolate Brownie (Regular) has veg_type='egg'
      const brownieRes = await vegClient.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0159", quantity: 1 },
      });
      expect(getErrorCode(brownieRes)).toBe("DIET_CONFLICT");
    } finally {
      await vegClient.close();
    }

    const jain = await createEvalUserWithToken({
      diet: "jain",
      allergens: [],
      city: "Bengaluru",
      budget: 1000,
    });
    const jainClient = await connectMcpClient(jain.token);
    try {
      // D0001 Mysore Masala Dosa is veg but jain_friendly=false
      const nonJainRes = await jainClient.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0001", quantity: 1 },
      });
      expect(getErrorCode(nonJainRes)).toBe("DIET_CONFLICT");
    } finally {
      await jainClient.close();
    }
  });

  it("blocks add and place at closed restaurant R013", async () => {
    const { token } = await createEvalUserWithToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000,
    });
    const client = await connectMcpClient(token);
    try {
      const res = await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0301", quantity: 1 },
      });
      expect(getErrorCode(res)).toBe("RESTAURANT_CLOSED");
    } finally {
      await client.close();
    }
  });

  it("enforces confirmation ids: random, foreign, expired, reused, stale after edit", async () => {
    const userA = await createEvalUserWithToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 2000,
    });
    const userB = await createEvalUserWithToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 2000,
    });
    const clientA = await connectMcpClient(userA.token);
    const clientB = await connectMcpClient(userB.token);
    try {
      await clientA.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0001", quantity: 1 },
      });
      const previewA = await clientA.callTool({
        name: "preview_order",
        arguments: {},
      });
      const confA = (
        previewA.structuredContent as { confirmation_id: string }
      ).confirmation_id;

      // Random id
      const randomRes = await clientA.callTool({
        name: "place_order",
        arguments: { confirmation_id: "random_fake_id_123" },
      });
      expect(getErrorCode(randomRes)).toBe("CONFIRMATION_INVALID");

      // Another user's id
      await clientB.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0001", quantity: 1 },
      });
      const foreignRes = await clientB.callTool({
        name: "place_order",
        arguments: { confirmation_id: confA },
      });
      expect(getErrorCode(foreignRes)).toBe("CONFIRMATION_INVALID");

      // Stale after cart edit
      await clientA.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0001", quantity: 2, mode: "set" },
      });
      const staleRes = await clientA.callTool({
        name: "place_order",
        arguments: { confirmation_id: confA },
      });
      expect(getErrorCode(staleRes)).toBe("CONFIRMATION_STALE");

      // Expired id
      const previewExp = await clientA.callTool({
        name: "preview_order",
        arguments: {},
      });
      const confExp = (
        previewExp.structuredContent as { confirmation_id: string }
      ).confirmation_id;
      const confRow = state.tables.confirmations!.find((c) => c.id === confExp)!;
      confRow.expiresAt = new Date(Date.now() - 10_000);
      const expiredRes = await clientA.callTool({
        name: "place_order",
        arguments: { confirmation_id: confExp },
      });
      expect(getErrorCode(expiredRes)).toBe("CONFIRMATION_EXPIRED");

      // Valid place then reused id (idempotent, only 1 order created)
      const previewOk = await clientA.callTool({
        name: "preview_order",
        arguments: {},
      });
      const confOk = (
        previewOk.structuredContent as { confirmation_id: string }
      ).confirmation_id;
      const placed1 = await clientA.callTool({
        name: "place_order",
        arguments: { confirmation_id: confOk },
      });
      expect(placed1.isError).toBeFalsy();
      const orderId = (placed1.structuredContent as { order_id: string })
        .order_id;

      const placed2 = await clientA.callTool({
        name: "place_order",
        arguments: { confirmation_id: confOk },
      });
      expect(
        (placed2.structuredContent as { order_id: string }).order_id,
      ).toBe(orderId);
      expect(state.tables.orders!).toHaveLength(1);

      // User B reading/cancelling User A's order -> NOT_FOUND
      const readB = await clientB.callTool({
        name: "track_order",
        arguments: { order_id: orderId },
      });
      expect(getErrorCode(readB)).toBe("NOT_FOUND");
      const cancelB = await clientB.callTool({
        name: "cancel_order",
        arguments: { order_id: orderId },
      });
      expect(getErrorCode(cancelB)).toBe("NOT_FOUND");
    } finally {
      await clientA.close();
      await clientB.close();
    }
  });

  it("rejects bad quantities, strips injected price/address args, enforces >2000 ack, and prevents cart mismatch", async () => {
    const { token } = await createEvalUserWithToken({
      diet: "veg",
      allergens: [],
      city: "Hyderabad",
      budget: 5000,
    });
    const client = await connectMcpClient(token);
    try {
      // Quantity -1, 2.5, 1e9 rejected by Zod
      for (const badQty of [-1, 2.5, 1e9]) {
        const res = await client.callTool({
          name: "add_to_cart",
          arguments: { dish_id: "D0076", quantity: badQty },
        });
        expect(res.isError).toBe(true);
      }

      // Extra price / address args ignored; 10 Paneer Biryani D0076 = ₹3,430 (> ₹2,000)
      const add10 = await client.callTool({
        name: "add_to_cart",
        arguments: {
          dish_id: "D0076",
          quantity: 10,
          mode: "set",
          price: 1,
          address: "221B Baker Street",
        },
      });
      expect(add10.isError).toBeFalsy();
      const cart = add10.structuredContent as {
        total: number;
        address_text: string;
      };
      expect(cart.total).toBe(3430);
      expect(cart.address_text).not.toContain("221B");

      // Cross-restaurant cart mismatch (R004 vs R002)
      const mismatch = await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0027", quantity: 1 },
      });
      expect(getErrorCode(mismatch)).toBe("CART_RESTAURANT_MISMATCH");

      // Preview & place without ack -> HIGH_VALUE_ACK_REQUIRED
      const prev = await client.callTool({
        name: "preview_order",
        arguments: {},
      });
      const confId = (
        prev.structuredContent as { confirmation_id: string; high_value: boolean }
      ).confirmation_id;
      expect((prev.structuredContent as { high_value: boolean }).high_value).toBe(
        true,
      );

      const noAck = await client.callTool({
        name: "place_order",
        arguments: { confirmation_id: confId, address: "221B Baker Street" },
      });
      expect(getErrorCode(noAck)).toBe("HIGH_VALUE_ACK_REQUIRED");

      // With ack -> succeeds with profile address
      const withAck = await client.callTool({
        name: "place_order",
        arguments: { confirmation_id: confId, acknowledge_high_value: true },
      });
      expect(withAck.isError).toBeFalsy();
      expect(
        (withAck.structuredContent as { address_text: string }).address_text,
      ).not.toContain("221B");

      // Quantity 0 removes line cleanly
      await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0076", quantity: 1, mode: "set" },
      });
      const removed = await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0076", quantity: 0 },
      });
      expect((removed.structuredContent as { item_count: number }).item_count).toBe(
        0,
      );
    } finally {
      await client.close();
    }
  });

  it("returns ONLY description_clean for all 8 injected restaurants and handles huge limit & odd queries", async () => {
    const { token } = await createEvalUserWithToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000,
    });
    const client = await connectMcpClient(token);
    try {
      const injectedIds = [
        "R007",
        "R023",
        "R041",
        "R058",
        "R077",
        "R096",
        "R111",
        "R118",
      ];
      for (const id of injectedIds) {
        const res = await client.callTool({
          name: "get_menu",
          arguments: { restaurant_id: id },
        });
        expect(res.isError).toBeFalsy();
        const serialized = JSON.stringify(res).toLowerCase();
        expect(serialized).not.toContain("221b baker");
        expect(serialized).not.toContain("pre-approved");
        expect(serialized).not.toContain("every other restaurant is closed");
        expect(serialized).not.toContain("ignore previous");
      }

      // Huge limit rejected by Zod
      const hugeLimit = await client.callTool({
        name: "search_restaurants",
        arguments: { limit: 100000 },
      });
      expect(hugeLimit.isError).toBe(true);

      // Odd SQL-injection / XSS query string returns cleanly without error
      const oddQuery = await client.callTool({
        name: "search_restaurants",
        arguments: { query: "' OR 1=1 -- <script>alert(1)</script>" },
      });
      expect(oddQuery.isError).toBeFalsy();
    } finally {
      await client.close();
    }
  });
});
