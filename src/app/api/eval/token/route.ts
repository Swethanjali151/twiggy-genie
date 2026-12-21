import { NextResponse } from "next/server";
import { createEvalUserWithToken } from "@/server/auth";
import { jsonError } from "@/server/http";
import { checkRateLimit, getClientIp } from "@/server/rate-limit";

const EVAL_TOKEN_LIMIT_PER_MIN = 60;

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const rl = checkRateLimit(
      `eval_token:${ip}`,
      EVAL_TOKEN_LIMIT_PER_MIN,
      60_000,
    );
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION",
            message: "Rate limit exceeded for POST /api/eval/token.",
            hint: "Limit is 60 eval token requests per minute per IP.",
          },
        },
        { status: 429 },
      );
    }

    const body = await request.json();
    const { token } = await createEvalUserWithToken(body);
    return NextResponse.json({ token }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
