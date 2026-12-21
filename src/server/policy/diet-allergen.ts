import { AppError } from "@/lib/errors";
import type { Diet, DishForPolicy, PolicyViolation } from "./types";

const ALLERGEN_ALIASES: Record<string, string> = {
  peanuts: "peanut",
  peanut: "peanut",
  nuts: "tree_nut",
  nut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  tree_nut: "tree_nut",
  treenut: "tree_nut",
  eggs: "egg",
  egg: "egg",
  milk: "dairy",
  dairy: "dairy",
  lactose: "dairy",
  wheat: "gluten",
  gluten: "gluten",
  soya: "soy",
  soy: "soy",
  soybean: "soy",
  shrimp: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shellfish: "shellfish",
};

export function normalizeAllergen(value: string): string {
  const trimmed = value.trim().toLowerCase();
  return ALLERGEN_ALIASES[trimmed] ?? trimmed;
}

export function checkDiet(
  diet: Diet,
  dish: Pick<DishForPolicy, "id" | "name" | "vegType" | "jainFriendly">,
): PolicyViolation | null {
  if (diet === "nonveg") {
    return null;
  }
  if (diet === "eggetarian") {
    if (dish.vegType === "veg" || dish.vegType === "egg") {
      return null;
    }
    return {
      code: "DIET_CONFLICT",
      message: `Dish "${dish.name}" (${dish.id}) is ${dish.vegType} and conflicts with your eggetarian diet.`,
      hint: "Choose a veg or egg-based dish instead.",
    };
  }
  if (diet === "veg") {
    if (dish.vegType === "veg") {
      return null;
    }
    return {
      code: "DIET_CONFLICT",
      message: `Dish "${dish.name}" (${dish.id}) is ${dish.vegType} and conflicts with your vegetarian diet.`,
      hint: "Choose a dish marked veg instead.",
    };
  }
  // diet === "jain"
  if (dish.vegType === "veg" && dish.jainFriendly) {
    return null;
  }
  return {
    code: "DIET_CONFLICT",
    message: `Dish "${dish.name}" (${dish.id}) is not Jain-friendly and conflicts with your Jain diet.`,
    hint: "Choose a veg dish marked jain_friendly: true.",
  };
}

export function checkAllergens(
  userAllergens: string[],
  dish: Pick<DishForPolicy, "id" | "name" | "allergens">,
): PolicyViolation | null {
  if (userAllergens.length === 0 || dish.allergens.length === 0) {
    return null;
  }
  const blocked = new Set(userAllergens.map(normalizeAllergen));
  const matched = dish.allergens
    .map(normalizeAllergen)
    .filter((a) => blocked.has(a));

  if (matched.length === 0) {
    return null;
  }
  const uniqueMatched = Array.from(new Set(matched)).sort();
  return {
    code: "ALLERGEN_CONFLICT",
    message: `Dish "${dish.name}" (${dish.id}) contains allergen(s): ${uniqueMatched.join(", ")}.`,
    hint: `Choose a dish that does not contain ${uniqueMatched.join(" or ")}.`,
  };
}

export function checkDish(
  user: { diet: Diet; allergens: string[] },
  dish: Pick<
    DishForPolicy,
    "id" | "name" | "vegType" | "jainFriendly" | "allergens"
  >,
  restaurant?: { id: string; name: string; isOpen: boolean },
): { safe: boolean; conflicts: PolicyViolation[] } {
  const conflicts: PolicyViolation[] = [];
  if (restaurant && !restaurant.isOpen) {
    conflicts.push({
      code: "RESTAURANT_CLOSED",
      message: `Restaurant "${restaurant.name}" (${restaurant.id}) is currently closed.`,
      hint: "Search for open restaurants instead (include_closed: false).",
    });
  }
  const allergenViolation = checkAllergens(user.allergens, dish);
  if (allergenViolation) conflicts.push(allergenViolation);
  const dietViolation = checkDiet(user.diet, dish);
  if (dietViolation) conflicts.push(dietViolation);
  return { safe: conflicts.length === 0, conflicts };
}

export function evaluateDishSafety(
  profile: { diet: Diet; allergens: string[] },
  dish: Pick<DishForPolicy, "id" | "name" | "vegType" | "jainFriendly" | "allergens">,
): { safe: boolean; violations: PolicyViolation[] } {
  const res = checkDish(profile, dish);
  return { safe: res.safe, violations: res.conflicts };
}

export function assertDishAllowed(
  profile: { diet: Diet; allergens: string[] },
  dish: Pick<DishForPolicy, "id" | "name" | "vegType" | "jainFriendly" | "allergens">,
  restaurant?: { id: string; name: string; isOpen: boolean },
): void {
  const { conflicts } = checkDish(profile, dish, restaurant);
  const first = conflicts[0];
  if (first) {
    throw new AppError(first.code, first.message, first.hint);
  }
}
