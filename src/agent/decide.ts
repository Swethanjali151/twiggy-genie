export type MessageIntent = "affirm" | "negate" | "edit" | "other";
export type MessageLanguage = "hinglish" | "en";

const HINGLISH_RE =
  /\b(bhai|yaar|bhej|kuch|ke andar|nahi|nahin|bilkul|haan|han|kar do|kardo|theek|thik|chahiye|de do|khana|teekha|meetha|mera|meri|aur|zyada|kam|abhi|jaldi|bhookh|mast|accha)\b/i;

export function detectLanguage(message: string): MessageLanguage {
  return HINGLISH_RE.test(message) ? "hinglish" : "en";
}

export interface DecideInput {
  message: string;
  cartEmpty: boolean;
  lastDishId?: string | null;
  matchingRestaurantsInCity?: number;
}

export interface DecideResult {
  action: "ask" | "act";
  reason: string;
  question?: string;
  options?: string[];
}

const AFFIRM_RE =
  /^(yes|yep|yeah|yup|y|ok|okay|sure|confirm|confirmed|go ahead|place it|order it|do it|proceed|looks good|sounds good|haan|han|ha|kar do|kardo|theek hai|thik hai|bilkul|chalega|done)(\b|[.!,\s])*$/i;

const NEGATE_RE =
  /^(no|nope|nah|cancel|stop|don't|dont|wait|hold on|never mind|nahi|nahin|ruko|mat karo)(\b|[.!,\s])*$/i;

const EDIT_RE =
  /\b(make it|change|swap|replace|remove|delete|add|instead|less spicy|more spicy|spicier|milder|quantity|qty|double|two|three|clear|switch|another|less)\b/i;

const ANAPHORA_WITHOUT_ITEM_RE =
  /\b(make it|double it|same again|one more|two of (it|them|those)|swap (it|that|this)|remove (it|that|this)|change (it|that|this))\b/i;

const ANCHOR_RE =
  /\b(biryani|dosa|idli|vada|upma|paneer|chicken|prawn|fish|egg|rice|noodles|fried rice|curry|dal|roti|naan|paratha|chaat|samosa|dabeli|brownie|dessert|sweet|cake|ice cream|salad|healthy|soup|burger|pizza|pasta|momos|roll|wrap|thali|lunch|dinner|breakfast|snack|south indian|north indian|chinese|seafood|street food|spicy|teekha|meetha|veg|jain|mild|under\s*\d+|below\s*\d+|₹\s*\d+|\d+\s*ke\s*andar|within\s*\d+\s*min|in\s*\d+\s*min|from\s+\w+|r\d{3}|d\d{4}|menu|restaurant|restaurants|show|list|track|cancel|cart|preview|usual|bhej)\b/i;

/**
 * Classifies the latest user message into affirm | negate | edit | other,
 * including common Hinglish confirmations.
 */
export function classifyMessageIntent(message: string): MessageIntent {
  const trimmed = message.trim();
  if (!trimmed) return "other";
  if (AFFIRM_RE.test(trimmed)) return "affirm";
  if (NEGATE_RE.test(trimmed)) return "negate";
  if (EDIT_RE.test(trimmed)) return "edit";
  return "other";
}

/**
 * Deterministic ask-versus-act policy (never relies on prompt text alone).
 * Rules:
 * - Ask exactly ONE clarifying question when:
 *   1. A reference has no antecedent (e.g. "make it two" with an empty cart).
 *   2. No anchor (no dish, cuisine, restaurant, or constraint, and an empty cart).
 *   3. A restaurant name matches several places or none in the user's city.
 * - Otherwise act.
 * - Never ask what the profile already answers (diet, allergens, city).
 * - Always offer 2 or 3 concrete options when asking.
 */
export function decideAction(input: DecideInput): DecideResult {
  const trimmed = input.message.trim();
  const intent = classifyMessageIntent(trimmed);

  if (intent === "affirm" || intent === "negate") {
    return {
      action: "act",
      reason: `clear_${intent}_response`,
    };
  }

  // Case 1: Restaurant lookup ambiguity (0 or multiple matches in city)
  if (
    input.matchingRestaurantsInCity !== undefined &&
    input.matchingRestaurantsInCity !== 1
  ) {
    if (input.matchingRestaurantsInCity === 0) {
      return {
        action: "ask",
        reason: "restaurant_not_found_in_city",
        question:
          "I couldn't find that exact restaurant in your city — would you like top-rated open spots nearby instead?",
        options: [
          "Show top-rated open restaurants",
          "Search by cuisine instead",
          "Fastest delivery under 30 min",
        ],
      };
    }
    return {
      action: "ask",
      reason: "restaurant_ambiguous_in_city",
      question:
        "Several restaurants match that name in your city — which one should I open?",
      options: [
        "Pick the highest-rated match",
        "Pick the fastest delivery match",
        "Show all matching restaurants",
      ],
    };
  }

  // Case 2: Reference with no antecedent (e.g. "make it two" with an empty cart)
  if (input.cartEmpty && ANAPHORA_WITHOUT_ITEM_RE.test(trimmed)) {
    return {
      action: "ask",
      reason: "anaphora_without_antecedent",
      question:
        "Your cart is empty right now — what would you like me to add?",
      options: [
        "Something spicy under ₹300",
        "A quick meal under 30 minutes",
        "Top-rated dishes near me",
      ],
    };
  }

  // Case 3: No anchor at all and empty cart (e.g. "something nice", "surprise me")
  if (input.cartEmpty && !ANCHOR_RE.test(trimmed)) {
    return {
      action: "ask",
      reason: "no_anchor",
      question: "What kind of meal are you in the mood for right now?",
      options: [
        "South Indian under ₹300",
        "Spicy biryani or North Indian",
        "Light healthy bowl or dessert",
      ],
    };
  }

  return {
    action: "act",
    reason: "sufficient_anchor",
  };
}
