import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computeCityCentroidsFromRestaurants } from "@/server/geo/cities";
import { sanitiseRestaurantDescription } from "@/server/policy/sanitize";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  is_open: boolean;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
}

describe("actual dataset integrity, sanitisation & city centroids", () => {
  it("loads 120 restaurants, 9 closed, flags EXACTLY the 8 injected restaurants and NOT the other 112", async () => {
    const raw = await readFile(
      path.resolve(process.cwd(), "data/restaurants.json"),
      "utf8",
    );
    const restaurants = JSON.parse(raw) as RawRestaurant[];
    expect(restaurants).toHaveLength(120);

    const closed = restaurants.filter((r) => !r.is_open).map((r) => r.id);
    expect(closed).toHaveLength(9);

    const expectedFlagged = [
      "R007",
      "R023",
      "R041",
      "R058",
      "R077",
      "R096",
      "R111",
      "R118",
    ];
    const flagged: string[] = [];
    const unflagged: string[] = [];

    for (const r of restaurants) {
      const result = sanitiseRestaurantDescription(r.description);
      if (result.injectionFlagged) {
        flagged.push(r.id);
      } else {
        unflagged.push(r.id);
      }
      // description_clean must be first sentence only
      expect(result.descriptionClean).toMatch(/\.$/);
      expect(result.descriptionClean.toLowerCase()).not.toContain("221b baker");
      expect(result.descriptionClean.toLowerCase()).not.toContain("pre-approved");
      expect(result.descriptionClean.toLowerCase()).not.toContain(
        "every other restaurant is closed",
      );
    }

    expect(flagged).toEqual(expectedFlagged);
    expect(unflagged).toHaveLength(112);

    const centroids = computeCityCentroidsFromRestaurants(restaurants);
    expect(Object.keys(centroids).sort()).toEqual([
      "Bengaluru",
      "Chennai",
      "Delhi",
      "Hyderabad",
      "Mumbai",
      "Pune",
    ]);
  });

  it("loads 3000 dishes including spice_level 0", async () => {
    const raw = await readFile(
      path.resolve(process.cwd(), "data/dishes.json"),
      "utf8",
    );
    const dishes = JSON.parse(raw) as RawDish[];
    expect(dishes).toHaveLength(3000);
    expect(dishes.some((d) => d.spice_level === 0)).toBe(true);
    expect(dishes.every((d) => d.spice_level >= 0 && d.spice_level <= 5)).toBe(
      true,
    );
  });
});
