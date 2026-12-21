import { describe, expect, it } from "vitest";
import { GET, POST } from "@/app/mcp/route";

describe("M3: MCP endpoint authentication", () => {
  it("returns 401 with WWW-Authenticate when Authorization header is missing", async () => {
    const res = await POST(
      new Request("http://localhost:3000/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
    );
    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toContain("Bearer");
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("UNAUTHENTICATED");
  });

  it("returns 401 with WWW-Authenticate on GET without bearer token", async () => {
    const res = await GET(new Request("http://localhost:3000/mcp"));
    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toContain("Bearer");
  });
});
