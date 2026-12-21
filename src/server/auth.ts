import { createHash, randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getDb } from "@/server/db";
import { apiTokens, users } from "@/server/db/schema";
import { getCityCentroids, getDefaultAddressForCity } from "@/server/geo/cities";
import {
  AllergenSchema,
  DietSchema,
  normalizeAllergen,
  type Allergen,
  type UserPolicyProfile,
} from "@/server/policy";

export const ALLOWED_CITIES = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
] as const;

export function resolveKnownCity(inputCity: string): string {
  const trimmed = inputCity.trim();
  const match = ALLOWED_CITIES.find(
    (c) => c.toLowerCase() === trimmed.toLowerCase(),
  );
  if (!match) {
    throw new AppError(
      "VALIDATION",
      `Unknown city "${inputCity}".`,
      `Use one of the supported cities: ${ALLOWED_CITIES.join(", ")}.`,
    );
  }
  return match;
}

export function normalizeAllergensList(rawAllergens: string[]): Allergen[] {
  const out = new Set<Allergen>();
  for (const raw of rawAllergens) {
    const normalized = normalizeAllergen(raw);
    const parsed = AllergenSchema.safeParse(normalized);
    if (!parsed.success) {
      throw new AppError(
        "VALIDATION",
        `Unknown allergen "${raw}".`,
        "Allowed allergens: dairy, gluten, soy, peanut, tree_nut, egg, shellfish (aliases supported: milk, lactose, wheat, soya, peanuts, nuts, prawn, shrimp).",
      );
    }
    out.add(parsed.data);
  }
  return Array.from(out).sort();
}

export const EvalTokenInputSchema = z.object({
  diet: DietSchema,
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1),
  budget: z.number().int().positive().max(100000).default(500),
});
export type EvalTokenInput = z.infer<typeof EvalTokenInputSchema>;

export const SignupInputSchema = z.object({
  name: z.string().min(1).max(80),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  diet: DietSchema.default("veg"),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1).default("Bengaluru"),
  address: z.string().min(3).max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  budget: z.number().int().positive().max(100000).default(500),
});

export const LoginInputSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const UpdateProfileInputSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  diet: DietSchema.optional(),
  allergens: z.array(z.string()).optional(),
  city: z.string().min(1).optional(),
  addressText: z.string().min(3).max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  budget: z.number().int().positive().max(100000).optional(),
});

export const CreateTokenInputSchema = z.object({
  label: z.string().min(1).max(60).default("MCP Token"),
});

export const SESSION_COOKIE_NAME = "twiggy_session";

export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

function generateOpaqueToken(): string {
  return `tg_${randomBytes(32).toString("base64url")}`;
}

export async function issueTokenForUser(
  userId: string,
  label = "session",
): Promise<{ id: string; token: string; label: string }> {
  const db = getDb();
  const id = `tok_${randomUUID()}`;
  const rawToken = generateOpaqueToken();
  await db.insert(apiTokens).values({
    id,
    userId,
    tokenHash: hashToken(rawToken),
    label,
  });
  return { id, token: rawToken, label };
}

export async function listUserTokens(userId: string) {
  const db = getDb();
  return db
    .select({
      id: apiTokens.id,
      label: apiTokens.label,
      createdAt: apiTokens.createdAt,
      revokedAt: apiTokens.revokedAt,
    })
    .from(apiTokens)
    .where(eq(apiTokens.userId, userId))
    .orderBy(desc(apiTokens.createdAt));
}

export async function revokeUserToken(userId: string, tokenId: string) {
  const db = getDb();
  const now = new Date();
  const updated = await db
    .update(apiTokens)
    .set({ revokedAt: now })
    .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId)))
    .returning({ id: apiTokens.id, revokedAt: apiTokens.revokedAt });

  if (updated.length === 0) {
    throw new AppError(
      "NOT_FOUND",
      `Token ${tokenId} was not found.`,
      "Verify the token id belongs to your account.",
    );
  }
  return updated[0]!;
}

export async function createEvalUserWithToken(
  rawInput: unknown,
): Promise<{ user: UserPolicyProfile; token: string }> {
  const input = EvalTokenInputSchema.parse(rawInput);
  const city = resolveKnownCity(input.city);
  const normalizedAllergens = normalizeAllergensList(input.allergens);
  const defaultAddr = getDefaultAddressForCity(city);

  const db = getDb();
  const userId = `usr_${randomUUID()}`;

  await db.insert(users).values({
    id: userId,
    email: `${userId}@eval.twiggy.local`,
    passwordHash: null,
    name: `Eval User (${input.diet})`,
    diet: input.diet,
    allergens: normalizedAllergens,
    city,
    addressText: defaultAddr.addressText,
    lat: defaultAddr.lat,
    lng: defaultAddr.lng,
    budget: input.budget,
  });

  const { token } = await issueTokenForUser(userId, "eval");
  return {
    user: {
      id: userId,
      diet: input.diet,
      allergens: normalizedAllergens,
      city,
      addressText: defaultAddr.addressText,
      lat: defaultAddr.lat,
      lng: defaultAddr.lng,
      budget: input.budget,
    },
    token,
  };
}

export async function signupUser(rawInput: unknown): Promise<{
  user: UserPolicyProfile & { name: string; email: string };
  token: string;
}> {
  const input = SignupInputSchema.parse(rawInput);
  const city = resolveKnownCity(input.city);
  const normalizedAllergens = normalizeAllergensList(input.allergens);
  const centroids = getCityCentroids();
  const cityCoords = centroids[city] ?? { lat: 12.9716, lng: 77.5946 };

  const lat = input.lat ?? cityCoords.lat;
  const lng = input.lng ?? cityCoords.lng;
  const addressText = input.address?.trim() || `Central ${city} (City Centroid)`;

  const db = getDb();
  const email = input.email.trim().toLowerCase();
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (existing.length > 0) {
    throw new AppError(
      "VALIDATION",
      "An account with this email already exists.",
      "Log in instead or use a different email address.",
    );
  }

  const userId = `usr_${randomUUID()}`;
  const passwordHash = await bcrypt.hash(input.password, 10);

  await db.insert(users).values({
    id: userId,
    email,
    passwordHash,
    name: input.name.trim(),
    diet: input.diet,
    allergens: normalizedAllergens,
    city,
    addressText,
    lat,
    lng,
    budget: input.budget,
  });

  const { token } = await issueTokenForUser(userId, "web");
  return {
    user: {
      id: userId,
      name: input.name.trim(),
      email,
      diet: input.diet,
      allergens: normalizedAllergens,
      city,
      addressText,
      lat,
      lng,
      budget: input.budget,
    },
    token,
  };
}

export async function loginUser(rawInput: unknown): Promise<{
  user: UserPolicyProfile & { name: string; email: string };
  token: string;
}> {
  const input = LoginInputSchema.parse(rawInput);
  const db = getDb();
  const email = input.email.trim().toLowerCase();
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (!row || !row.passwordHash) {
    throw new AppError(
      "UNAUTHENTICATED",
      "Invalid email or password.",
      "Check your credentials and try again.",
    );
  }
  const ok = await bcrypt.compare(input.password, row.passwordHash);
  if (!ok) {
    throw new AppError(
      "UNAUTHENTICATED",
      "Invalid email or password.",
      "Check your credentials and try again.",
    );
  }
  const { token } = await issueTokenForUser(row.id, "web");
  return {
    user: {
      id: row.id,
      name: row.name,
      email: row.email,
      diet: row.diet,
      allergens: row.allergens,
      city: row.city,
      addressText: row.addressText,
      lat: row.lat,
      lng: row.lng,
      budget: row.budget,
    },
    token,
  };
}

export async function updateUserProfile(userId: string, rawInput: unknown) {
  const input = UpdateProfileInputSchema.parse(rawInput);
  const db = getDb();

  const [existing] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!existing) {
    throw new AppError(
      "NOT_FOUND",
      "User not found.",
      "Log in again.",
    );
  }

  const nextCity = input.city ? resolveKnownCity(input.city) : existing.city;
  const centroids = getCityCentroids();
  const cityCoords = centroids[nextCity] ?? { lat: existing.lat, lng: existing.lng };

  const [updated] = await db
    .update(users)
    .set({
      name: input.name?.trim() ?? existing.name,
      diet: input.diet ?? existing.diet,
      allergens: input.allergens
        ? normalizeAllergensList(input.allergens)
        : existing.allergens,
      city: nextCity,
      addressText: input.addressText?.trim() ?? existing.addressText,
      lat: input.lat ?? (input.city ? cityCoords.lat : existing.lat),
      lng: input.lng ?? (input.city ? cityCoords.lng : existing.lng),
      budget: input.budget ?? existing.budget,
    })
    .where(eq(users.id, userId))
    .returning();

  const row = updated!;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    diet: row.diet,
    allergens: row.allergens,
    city: row.city,
    addressText: row.addressText,
    lat: row.lat,
    lng: row.lng,
    budget: row.budget,
  };
}

export async function authenticateBearerToken(
  rawToken: string | null | undefined,
): Promise<UserPolicyProfile & { name: string; email: string }> {
  if (!rawToken || !rawToken.trim()) {
    throw new AppError(
      "UNAUTHENTICATED",
      "Missing bearer token.",
      "Provide Authorization: Bearer <token>. You can obtain a test token from POST /api/eval/token.",
    );
  }
  const db = getDb();
  const [match] = await db
    .select({ user: users })
    .from(apiTokens)
    .innerJoin(users, eq(apiTokens.userId, users.id))
    .where(
      and(
        eq(apiTokens.tokenHash, hashToken(rawToken.trim())),
        isNull(apiTokens.revokedAt),
      ),
    )
    .limit(1);

  if (!match) {
    throw new AppError(
      "UNAUTHENTICATED",
      "Invalid or revoked bearer token.",
      "Obtain a fresh token from login or POST /api/eval/token.",
    );
  }
  return {
    id: match.user.id,
    name: match.user.name,
    email: match.user.email,
    diet: match.user.diet,
    allergens: match.user.allergens,
    city: match.user.city,
    addressText: match.user.addressText,
    lat: match.user.lat,
    lng: match.user.lng,
    budget: match.user.budget,
  };
}

export function extractBearerFromHeader(header: string | null): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() ?? null;
}

export function extractCookieToken(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const [k, ...rest] = part.trim().split("=");
    if (k === SESSION_COOKIE_NAME) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

export async function requireUser(
  request: Request,
): Promise<UserPolicyProfile & { name: string; email: string }> {
  const bearer = extractBearerFromHeader(request.headers.get("authorization"));
  if (bearer) {
    return authenticateBearerToken(bearer);
  }
  const cookieToken = extractCookieToken(request.headers.get("cookie"));
  if (cookieToken) {
    return authenticateBearerToken(cookieToken);
  }
  throw new AppError(
    "UNAUTHENTICATED",
    "Authentication required.",
    "Log in or pass Authorization: Bearer <token>.",
  );
}

// Backward-compatible alias used across existing API routes.
export const authenticateRequest = requireUser;
