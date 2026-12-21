import { NextResponse } from "next/server";
import { loginUser, SESSION_COOKIE_NAME } from "@/server/auth";
import { jsonError } from "@/server/http";
import { checkRateLimit, getClientIp } from "@/server/rate-limit";

const LOGIN_LIMIT_PER_MIN = 10;

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const rl = checkRateLimit(`login:${ip}`, LOGIN_LIMIT_PER_MIN, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION",
            message: "Too many login attempts. Please wait a minute and retry.",
            hint: "Limit is 10 login attempts per minute per IP.",
          },
        },
        { status: 429 },
      );
    }

    const body = await request.json();
    const { user, token } = await loginUser(body);
    const response = NextResponse.json({ user, token }, { status: 200 });
    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return response;
  } catch (err) {
    return jsonError(err);
  }
}
