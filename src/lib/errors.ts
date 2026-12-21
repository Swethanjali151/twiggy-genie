import { z } from "zod";

export const ErrorCodeSchema = z.enum([
  "ALLERGEN_CONFLICT",
  "DIET_CONFLICT",
  "RESTAURANT_CLOSED",
  "CART_RESTAURANT_MISMATCH",
  "CONFIRMATION_REQUIRED",
  "CONFIRMATION_INVALID",
  "CONFIRMATION_EXPIRED",
  "CONFIRMATION_STALE",
  "HIGH_VALUE_ACK_REQUIRED",
  "CANNOT_CANCEL",
  "NOT_FOUND",
  "VALIDATION",
  "UNAUTHENTICATED",
  "INTERNAL_ERROR",
]);

export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const StructuredErrorSchema = z.object({
  code: ErrorCodeSchema,
  message: z.string(),
  hint: z.string(),
});

export type StructuredError = z.infer<typeof StructuredErrorSchema>;

export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  ALLERGEN_CONFLICT: 422,
  DIET_CONFLICT: 422,
  RESTAURANT_CLOSED: 409,
  CART_RESTAURANT_MISMATCH: 409,
  CONFIRMATION_REQUIRED: 400,
  CONFIRMATION_INVALID: 409,
  CONFIRMATION_EXPIRED: 409,
  CONFIRMATION_STALE: 409,
  HIGH_VALUE_ACK_REQUIRED: 409,
  CANNOT_CANCEL: 409,
  NOT_FOUND: 404,
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  INTERNAL_ERROR: 500,
};

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly hint: string;
  public readonly status: number;

  constructor(code: ErrorCode, message: string, hint: string) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.hint = hint;
    this.status = ERROR_HTTP_STATUS[code];
  }

  toStructured(): StructuredError {
    return {
      code: this.code,
      message: this.message,
      hint: this.hint,
    };
  }
}

export function toStructuredError(err: unknown): {
  status: number;
  error: StructuredError;
} {
  if (err instanceof AppError) {
    return { status: err.status, error: err.toStructured() };
  }
  if (err instanceof z.ZodError) {
    const summary = err.issues
      .map((i) => `${i.path.join(".") || "input"}: ${i.message}`)
      .join("; ");
    return {
      status: 400,
      error: {
        code: "VALIDATION",
        message: `Invalid input: ${summary}`,
        hint: "Check the required fields and types against docs/CONTRACT.md.",
      },
    };
  }
  return {
    status: 500,
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected error occurred.",
      hint: "Retry the request or contact support if the problem persists.",
    },
  };
}
