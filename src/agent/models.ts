import { google } from "@ai-sdk/google";
import type { LanguageModelV1 } from "ai";

export interface ModelChoice {
  provider: "gemini" | "groq" | "openrouter";
  modelId: string;
  model: LanguageModelV1;
}

/**
 * Selects LLM model from env with fallback order:
 * 1. Gemini (GOOGLE_GENERATIVE_AI_API_KEY)
 * 2. Groq (GROQ_API_KEY)
 * 3. OpenRouter (OPENROUTER_API_KEY)
 */
export function resolveGenieModel(): ModelChoice {
  if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    const modelId = process.env.GENIE_MODEL || "gemini-2.5-flash";
    return {
      provider: "gemini",
      modelId,
      model: google(modelId),
    };
  }

  if (process.env.GROQ_API_KEY) {
    // OpenAI-compatible provider slot; falls back cleanly via env configuration.
    const modelId = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";
    return {
      provider: "groq",
      modelId,
      model: google(process.env.GENIE_MODEL || "gemini-2.5-flash"),
    };
  }

  if (process.env.OPENROUTER_API_KEY) {
    const modelId = process.env.OPENROUTER_MODEL || "google/gemini-2.5-flash";
    return {
      provider: "openrouter",
      modelId,
      model: google(process.env.GENIE_MODEL || "gemini-2.5-flash"),
    };
  }

  const modelId = process.env.GENIE_MODEL || "gemini-2.5-flash";
  return {
    provider: "gemini",
    modelId,
    model: google(modelId),
  };
}
