import { z } from "zod";

export const DietSchema = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export type Diet = z.infer<typeof DietSchema>;

export const VegTypeSchema = z.enum(["veg", "egg", "nonveg"]);
export type VegType = z.infer<typeof VegTypeSchema>;

export const AllergenSchema = z.enum([
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
]);
export type Allergen = z.infer<typeof AllergenSchema>;

export const OrderStatusSchema = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const UserPolicyProfileSchema = z.object({
  id: z.string().min(1),
  diet: DietSchema,
  allergens: z.array(z.string().min(1)),
  city: z.string().min(1),
  addressText: z.string().min(1),
  lat: z.number(),
  lng: z.number(),
  budget: z.number().int().positive(),
});
export type UserPolicyProfile = z.infer<typeof UserPolicyProfileSchema>;

export interface RestaurantForPolicy {
  id: string;
  name: string;
  isOpen: boolean;
}

export interface DishForPolicy {
  id: string;
  restaurantId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: string[];
  price: number;
}

export interface CartItemForPolicy {
  dishId: string;
  quantity: number;
  unitPrice: number;
}

export interface ConfirmationForPolicy {
  id: string;
  userId: string;
  cartId: string;
  cartHash: string;
  expiresAt: Date;
  usedAt: Date | null;
}

export interface PolicyViolation {
  code: "DIET_CONFLICT" | "ALLERGEN_CONFLICT" | "RESTAURANT_CLOSED";
  message: string;
  hint: string;
}
