import { readFileSync } from "node:fs";
import path from "node:path";
import { getTableName, type Column } from "drizzle-orm";
import { sanitiseRestaurantDescription } from "@/server/policy/sanitize";

type Row = Record<string, unknown>;

const CAMEL_TO_SNAKE: Record<string, string> = {
  userId: "user_id",
  tokenHash: "token_hash",
  createdAt: "created_at",
  revokedAt: "revoked_at",
  passwordHash: "password_hash",
  addressText: "address_text",
  openHours: "open_hours",
  isOpen: "is_open",
  priceBand: "price_band",
  descriptionClean: "description_clean",
  injectionFlagged: "injection_flagged",
  descriptionRaw: "description_raw",
  restaurantId: "restaurant_id",
  vegType: "veg_type",
  jainFriendly: "jain_friendly",
  spiceLevel: "spice_level",
  prepMinutes: "prep_minutes",
  updatedAt: "updated_at",
  cartId: "cart_id",
  dishId: "dish_id",
  cartHash: "cart_hash",
  highValue: "high_value",
  expiresAt: "expires_at",
  usedAt: "used_at",
  etaMinutes: "eta_minutes",
  placedAt: "placed_at",
  cancelledAt: "cancelled_at",
  orderId: "order_id",
};

const SNAKE_TO_CAMEL = Object.fromEntries(
  Object.entries(CAMEL_TO_SNAKE).map(([k, v]) => [v, k]),
);

function getProp(row: Row, colName: string): unknown {
  if (colName in row) return row[colName];
  const camel = SNAKE_TO_CAMEL[colName];
  if (camel && camel in row) return row[camel];
  const snake = CAMEL_TO_SNAKE[colName];
  if (snake && snake in row) return row[snake];
  return undefined;
}

function sqlLikeMatch(value: unknown, pattern: string): boolean {
  const str = String(value ?? "");
  const escaped = pattern
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/%/g, ".*")
    .replace(/_/g, ".");
  return new RegExp(`^${escaped}$`, "i").test(str);
}

interface SqlChunk {
  value?: unknown;
  name?: string;
  queryChunks?: unknown[];
  encoder?: unknown;
}

function extractExpr(node: unknown, row: Row): boolean {
  if (!node || typeof node !== "object") return true;
  const obj = node as SqlChunk;
  if (!Array.isArray(obj.queryChunks)) return true;

  const chunks = obj.queryChunks;
  // Detect compound logical expressions wrapped in parens
  const rawTokens = chunks
    .map((c) => {
      if (c && typeof c === "object" && Array.isArray((c as SqlChunk).value)) {
        return ((c as SqlChunk).value as string[]).join("");
      }
      return "";
    })
    .join(" ");

  if (rawTokens.includes(" and ")) {
    return chunks
      .filter((c) => c && typeof c === "object" && Array.isArray((c as SqlChunk).queryChunks))
      .every((c) => extractExpr(c, row));
  }
  if (rawTokens.includes(" or ")) {
    const subs = chunks.filter(
      (c) => c && typeof c === "object" && Array.isArray((c as SqlChunk).queryChunks),
    );
    if (subs.length > 0) {
      return subs.some((c) => extractExpr(c, row));
    }
  }

  // Strip outer parens single child
  const subExprs = chunks.filter(
    (c) => c && typeof c === "object" && Array.isArray((c as SqlChunk).queryChunks),
  );
  if (
    subExprs.length === 1 &&
    !chunks.some((c) => c && typeof c === "object" && "name" in (c as object) && "table" in (c as object))
  ) {
    return extractExpr(subExprs[0], row);
  }

  // Find column chunk & param value
  let col: Column | null = null;
  let param: unknown = undefined;
  let hasParam = false;
  for (const c of chunks) {
    if (c && typeof c === "object" && "table" in c && "name" in c) {
      col = c as Column;
    } else if (c && typeof c === "object" && "encoder" in c && "value" in c) {
      param = (c as SqlChunk).value;
      hasParam = true;
    }
  }

  if (!col) return true;
  const colName = col.name;
  const cell = getProp(row, colName);

  if (rawTokens.includes("is null")) {
    return cell === null || cell === undefined;
  }
  if (rawTokens.includes("not in")) {
    const list = Array.isArray(param) ? param : [];
    return !list.includes(cell);
  }
  if (!hasParam) return true;

  if (rawTokens.includes("ilike")) {
    return sqlLikeMatch(cell, String(param));
  }
  if (rawTokens.includes(">=")) {
    return Number(cell) >= Number(param);
  }
  if (rawTokens.includes("<=")) {
    return Number(cell) <= Number(param);
  }
  if (rawTokens.includes("=")) {
    if (cell instanceof Date && param instanceof Date) {
      return cell.getTime() === param.getTime();
    }
    return cell === param;
  }
  return true;
}

export interface InMemoryDbState {
  tables: Record<string, Row[]>;
}

export function createInMemoryDb() {
  const dataDir = path.resolve(process.cwd(), "data");
  const rawRestaurants = JSON.parse(
    readFileSync(path.join(dataDir, "restaurants.json"), "utf8"),
  ) as Row[];
  const rawDishes = JSON.parse(
    readFileSync(path.join(dataDir, "dishes.json"), "utf8"),
  ) as Row[];

  const restaurants: Row[] = rawRestaurants.map((r) => {
    const clean = sanitiseRestaurantDescription(String(r.description));
    return {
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
      descriptionClean: clean.descriptionClean,
      injectionFlagged: clean.injectionFlagged,
      descriptionRaw: clean.descriptionRaw,
    };
  });

  const dishes: Row[] = rawDishes.map((d) => ({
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
  }));

  const state: InMemoryDbState = {
    tables: {
      users: [],
      api_tokens: [],
      restaurants,
      dishes,
      carts: [],
      cart_items: [],
      confirmations: [],
      orders: [],
      order_events: [],
      chat_threads: [],
      chat_messages: [],
    },
  };

  function projectRow(row: Row, projection?: Record<string, unknown>): Row {
    if (!projection) return { ...row };
    const out: Row = {};
    for (const [k, v] of Object.entries(projection)) {
      if (v && typeof v === "object" && "name" in (v as object)) {
        out[k] = getProp(row, (v as Column).name);
      } else if (v && typeof v === "object") {
        // nested projection (e.g. { dish: dishes, restaurant: { id: ... } })
        if ("getSQL" in (v as object) || Symbol.for("drizzle:Columns") in (v as object)) {
          out[k] = { ...row };
        } else {
          out[k] = projectRow(row, v as Record<string, unknown>);
        }
      }
    }
    return out;
  }

  function makeSelect(projection?: Record<string, unknown>) {
    let baseTable = "";
    const joins: Array<{ table: string; onExpr: unknown }> = [];
    let whereExpr: unknown = null;
    let limitNum: number | null = null;

    const execute = (): Row[] => {
      let rows: Array<{ merged: Row; byTable: Record<string, Row> }> = (
        state.tables[baseTable] ?? []
      ).map((r) => ({ merged: { ...r }, byTable: { [baseTable]: r } }));

      for (const j of joins) {
        const rightRows = state.tables[j.table] ?? [];
        const next: Array<{ merged: Row; byTable: Record<string, Row> }> = [];
        for (const left of rows) {
          for (const rr of rightRows) {
            // Simple FK matching for the known schema joins
            const matched =
              (j.table === "users" && left.merged.userId === rr.id) ||
              (j.table === "dishes" && left.merged.dishId === rr.id) ||
              (j.table === "restaurants" &&
                (left.byTable.dishes?.restaurantId === rr.id ||
                  left.merged.restaurantId === rr.id));
            if (matched) {
              next.push({
                merged: { ...rr, ...left.merged },
                byTable: { ...left.byTable, [j.table]: rr },
              });
            }
          }
        }
        rows = next;
      }

      if (whereExpr) {
        rows = rows.filter((entry) => extractExpr(whereExpr, entry.merged));
      }

      const mapped = rows.map((entry) => {
        if (!projection) return entry.merged;
        const out: Row = {};
        for (const [k, v] of Object.entries(projection)) {
          if (v && typeof v === "object" && "table" in (v as object) && "name" in (v as object)) {
            const col = v as Column;
            const tName = getTableName(col.table);
            const src = entry.byTable[tName] ?? entry.merged;
            out[k] = getProp(src, col.name);
          } else if (v && typeof v === "object") {
            const maybeTableName = (() => {
              try {
                return getTableName(v as never);
              } catch {
                return null;
              }
            })();
            if (maybeTableName && entry.byTable[maybeTableName]) {
              out[k] = { ...entry.byTable[maybeTableName] };
            } else {
              const nested: Row = {};
              for (const [nk, nv] of Object.entries(v as Record<string, unknown>)) {
                if (nv && typeof nv === "object" && "table" in (nv as object) && "name" in (nv as object)) {
                  const col = nv as Column;
                  const tName = getTableName(col.table);
                  const src = entry.byTable[tName] ?? entry.merged;
                  nested[nk] = getProp(src, col.name);
                }
              }
              out[k] = nested;
            }
          }
        }
        return out;
      });

      return limitNum !== null ? mapped.slice(0, limitNum) : mapped;
    };

    const builder = {
      from(table: unknown) {
        baseTable = getTableName(table as never);
        return builder;
      },
      innerJoin(table: unknown, onExpr: unknown) {
        joins.push({ table: getTableName(table as never), onExpr });
        return builder;
      },
      where(expr: unknown) {
        whereExpr = expr;
        return builder;
      },
      orderBy() {
        return builder;
      },
      limit(n: number) {
        limitNum = n;
        return builder;
      },
      then<T>(resolve: (value: Row[]) => T) {
        return Promise.resolve(execute()).then(resolve);
      },
    };
    return builder;
  }

  const db = {
    select: (projection?: Record<string, unknown>) => makeSelect(projection),
    insert(table: unknown) {
      const tName = getTableName(table as never);
      return {
        values(raw: Row | Row[]) {
          const items = Array.isArray(raw) ? raw : [raw];
          const inserted = items.map((item) => {
            const row: Row = {
              createdAt: new Date(),
              updatedAt: new Date(),
              revokedAt: null,
              usedAt: null,
              cancelledAt: null,
              ...item,
            };
            state.tables[tName]!.push(row);
            return row;
          });
          return {
            returning: async () => inserted,
            then: <T>(resolve: (v: Row[]) => T) =>
              Promise.resolve(inserted).then(resolve),
          };
        },
      };
    },
    update(table: unknown) {
      const tName = getTableName(table as never);
      let patch: Row = {};
      return {
        set(p: Row) {
          patch = p;
          return {
            where(whereExpr: unknown) {
              const target = (state.tables[tName] ?? []).filter((r) =>
                extractExpr(whereExpr, r),
              );
              for (const row of target) {
                Object.assign(row, patch);
              }
              return {
                returning: async (proj?: Record<string, unknown>) =>
                  target.map((r) => projectRow(r, proj)),
                then: <T>(resolve: (v: Row[]) => T) =>
                  Promise.resolve(target).then(resolve),
              };
            },
          };
        },
      };
    },
    delete(table: unknown) {
      const tName = getTableName(table as never);
      return {
        where(whereExpr: unknown) {
          const rows = state.tables[tName] ?? [];
          state.tables[tName] = rows.filter((r) => !extractExpr(whereExpr, r));
          return Promise.resolve([]);
        },
      };
    },
  };

  return { db, state };
}
