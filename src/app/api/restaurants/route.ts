import { NextResponse } from "next/server";
import { requireUser } from "@/server/auth";
import { jsonError } from "@/server/http";
import { searchRestaurants } from "@/server/services/commerce";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    const { searchParams } = new URL(request.url);
    const num = (key: string) =>
      searchParams.get(key) !== null ? Number(searchParams.get(key)) : undefined;

    const result = await searchRestaurants(user, {
      city: searchParams.get("city") ?? undefined,
      cuisine: searchParams.get("cuisine") ?? undefined,
      veg_only: searchParams.get("veg_only") === "true" ? true : undefined,
      max_price: num("max_price"),
      min_rating: num("min_rating"),
      max_eta_minutes: num("max_eta_minutes"),
      min_spice: num("min_spice"),
      max_spice: num("max_spice"),
      query: searchParams.get("query") ?? undefined,
      limit: num("limit") ?? 10,
      include_closed: searchParams.get("include_closed") === "true",
    });
    return NextResponse.json(result);
  } catch (err) {
    return jsonError(err);
  }
}
