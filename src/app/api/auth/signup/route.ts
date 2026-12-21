import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, signupUser } from "@/server/auth";
import { jsonError } from "@/server/http";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { user, token } = await signupUser(body);
    const response = NextResponse.json({ user, token }, { status: 201 });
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
