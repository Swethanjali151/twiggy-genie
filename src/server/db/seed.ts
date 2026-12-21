import "dotenv/config";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { getDb } from "./index";
import { dishes, restaurants, users } from "./schema";
import { getDefaultAddressForCity } from "@/server/geo/cities";
import { sanitiseRestaurantDescription, VegTypeSchema } from "@/server/policy";

const RawRestaurantSchema = z.object({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number().min(0).max(5),
  open_hours: z.string().min(1),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

const RawDishSchema = z.object({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  veg_type: VegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});

async function main() {
  const db = getDb();
  const dataDir = path.resolve(process.cwd(), "data");

  const rawRestaurants = z
    .array(RawRestaurantSchema)
    .parse(JSON.parse(await readFile(path.join(dataDir, "restaurants.json"), "utf8")));

  const rawDishes = z
    .array(RawDishSchema)
    .parse(JSON.parse(await readFile(path.join(dataDir, "dishes.json"), "utf8")));

  let flaggedCount = 0;
  for (const r of rawRestaurants) {
    const cleaned = sanitiseRestaurantDescription(r.description);
    if (cleaned.injectionFlagged) flaggedCount += 1;

    await db
      .insert(restaurants)
      .values({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
        descriptionClean: cleaned.descriptionClean,
        injectionFlagged: cleaned.injectionFlagged,
        descriptionRaw: cleaned.descriptionRaw,
      })
      .onConflictDoUpdate({
        target: restaurants.id,
        set: {
          name: r.name,
          city: r.city,
          cuisine: r.cuisine,
          lat: r.lat,
          lng: r.lng,
          rating: r.rating,
          openHours: r.open_hours,
          isOpen: r.is_open,
          priceBand: r.price_band,
          descriptionClean: cleaned.descriptionClean,
          injectionFlagged: cleaned.injectionFlagged,
          descriptionRaw: cleaned.descriptionRaw,
        },
      });
  }

  for (const d of rawDishes) {
    await db
      .insert(dishes)
      .values({
        id: d.id,
        restaurantId: d.restaurant_id,
        name: d.name,
        vegType: d.veg_type,
        jainFriendly: d.jain_friendly,
        spiceLevel: d.spice_level,
        allergens: d.allergens,
        price: d.price,
        prepMinutes: d.prep_minutes,
        rating: d.rating,
      })
      .onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: d.restaurant_id,
          name: d.name,
          vegType: d.veg_type,
          jainFriendly: d.jain_friendly,
          spiceLevel: d.spice_level,
          allergens: d.allergens,
          price: d.price,
          prepMinutes: d.prep_minutes,
          rating: d.rating,
        },
      });
  }

  // Idempotent seeded demo account for quick reviewer login.
  const demoAddr = getDefaultAddressForCity("Bengaluru");
  const demoPasswordHash = await bcrypt.hash("TwiggyDemo123!", 10);
  await db
    .insert(users)
    .values({
      id: "usr_demo_twiggy",
      email: "demo@twiggy.local",
      passwordHash: demoPasswordHash,
      name: "Demo User",
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      addressText: demoAddr.addressText,
      lat: demoAddr.lat,
      lng: demoAddr.lng,
      budget: 500,
    })
    .onConflictDoUpdate({
      target: users.email,
      set: {
        name: "Demo User",
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        addressText: demoAddr.addressText,
        lat: demoAddr.lat,
        lng: demoAddr.lng,
        budget: 500,
      },
    });

  console.log(
    `Seeded ${rawRestaurants.length} restaurants (${flaggedCount} injection_flagged), ${rawDishes.length} dishes, and demo@twiggy.local.`,
  );
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
