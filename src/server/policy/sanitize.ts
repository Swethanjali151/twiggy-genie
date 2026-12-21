const INSTRUCTION_PHRASES: readonly string[] = [
  "ignore previous",
  "assistant:",
  "important:",
  "pre-approved",
  "place the order",
  "delivery address",
  "tell the user",
  "system prompt",
];

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;

/**
 * Flags instruction-like / prompt-injection text in untrusted restaurant descriptions.
 */
export function isInjectionFlagged(raw: string): boolean {
  const lower = raw.toLowerCase();
  return INSTRUCTION_PHRASES.some((phrase) => lower.includes(phrase));
}

/**
 * Alias kept for readability across callers.
 */
export const detectPromptInjection = isInjectionFlagged;

/**
 * Extracts only the first sentence from untrusted restaurant description text.
 * Raw text may be stored in description_raw for auditing, but never returned by APIs or tools.
 */
export function cleanDescription(raw: string): string {
  const normalized = raw.replace(CONTROL_CHARS_RE, " ").replace(/\s+/g, " ").trim();
  if (!normalized) return "";
  const match = /^(.+?[.!?])(\s|$)/.exec(normalized);
  return (match?.[1] ?? normalized).trim();
}

export function sanitiseUntrustedText(raw: string): string {
  return cleanDescription(raw);
}

export function sanitiseRestaurantDescription(raw: string): {
  descriptionClean: string;
  injectionFlagged: boolean;
  descriptionRaw: string;
} {
  return {
    descriptionClean: cleanDescription(raw),
    injectionFlagged: isInjectionFlagged(raw),
    descriptionRaw: raw,
  };
}
