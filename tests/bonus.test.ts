import { describe, expect, it } from "vitest";
import { decideAction, detectLanguage } from "@/agent/decide";
import {
  buildContextualSuggestions,
  getIstHour,
  isRainWeatherCode,
} from "@/server/services/suggestions";
import { GROUP_TTL_MS } from "@/server/policy";

describe("Bonus A: Hinglish detection & routing", () => {
  it("detects Hinglish phrases and acts when anchored", () => {
    const anchored = [
      "bhai kuch spicy veg bhej do 300 ke andar, peanut allergy hai",
      "yaar light jain khana chahiye 350 ke andar",
      "bina dairy ke teekha veg dinner chahiye 350 ke andar",
      "raat ke liye kuch meetha dessert 200 ke andar",
    ];
    for (const phrase of anchored) {
      expect(detectLanguage(phrase)).toBe("hinglish");
      expect(decideAction({ message: phrase, cartEmpty: true }).action).toBe(
        "act",
      );
    }

    const vague = "kuch accha sa khana dikhao";
    expect(detectLanguage(vague)).toBe("hinglish");
    expect(decideAction({ message: vague, cartEmpty: true }).action).toBe("ask");

    expect(detectLanguage("Order spicy veg under 300")).toBe("en");
  });
});

describe("Bonus C: IST time-of-day & Open-Meteo weather suggestions", () => {
  it("computes IST hour correctly (UTC + 5:30)", () => {
    // 06:30 UTC === 12:00 IST
    expect(getIstHour(new Date("2026-12-21T06:30:00Z"))).toBe(12);
    // 18:30 UTC === 00:00 IST
    expect(getIstHour(new Date("2026-12-21T18:30:00Z"))).toBe(0);
  });

  it("maps rainy weather to hot biryani/dosa and after-dinner to desserts", () => {
    expect(isRainWeatherCode(61)).toBe(true);
    expect(isRainWeatherCode(0)).toBe(false);

    const rainy = buildContextualSuggestions({
      istHour: 15,
      temperatureC: 24,
      weatherCode: 61,
      city: "Bengaluru",
    });
    expect(rainy[0]?.prompt.toLowerCase()).toContain("biryani");

    const afterDinner = buildContextualSuggestions({
      istHour: 22,
      temperatureC: 22,
      weatherCode: 0,
      city: "Mumbai",
    });
    expect(afterDinner[0]?.prompt.toLowerCase()).toContain("dessert");
  });
});

describe("Bonus D: group order TTL", () => {
  it("expires group order share links after exactly 2 hours", () => {
    expect(GROUP_TTL_MS).toBe(2 * 60 * 60 * 1000);
  });
});
