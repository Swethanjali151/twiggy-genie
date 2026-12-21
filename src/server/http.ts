import { NextResponse } from "next/server";
import { toStructuredError } from "@/lib/errors";

export function jsonError(err: unknown) {
  const { status, error } = toStructuredError(err);
  return NextResponse.json({ error }, { status });
}
