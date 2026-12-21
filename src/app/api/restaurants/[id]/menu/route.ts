import { NextResponse } from "next/server";
import { requireUser } from "@/server/auth";
import { jsonError } from "@/server/http";
import { getMenu } from "@/server/services/commerce";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    const num = (key: string) =>
      searchParams.get(key) !== null ? Number(searchParams.get(key)) : undefined;

    const result = await getMenu(user, {
      restaurant_id: id,
      include_unsafe: searchParams.get("include_unsafe") === "true",
      min_spice: num("min_spice"),
      max_spice: num("max_spice"),
      max_price: num("max_price"),
      query: searchParams.get("query") ?? undefined,
    });
    return NextResponse.json(result);
  } catch (err) {
    return jsonError(err);
  }
}
