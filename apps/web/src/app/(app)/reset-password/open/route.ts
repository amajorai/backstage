import { type NextRequest, NextResponse } from "next/server";
import { RESET_TOKEN_COOKIE } from "@/lib/reset-token";

/** As long as the link itself works (packages/auth/src/password-reset.ts). */
const KEEP_SECONDS = 1800;

/**
 * Where the link in the password reset mail lands, with `token` when the link
 * is good and `error` when it is not. The token moves into a cookie that only
 * the reset page gets, so it stays out of the address bar, the history and
 * the page addresses that analytics sees.
 */
export function GET(request: NextRequest): NextResponse {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const response = new NextResponse(null, {
    status: 303,
    headers: { "Cache-Control": "no-store", Location: "/reset-password" },
  });
  response.cookies.set({
    name: RESET_TOKEN_COOKIE,
    value: token,
    httpOnly: true,
    // Zero removes the token of an earlier link.
    maxAge: token ? KEEP_SECONDS : 0,
    path: "/reset-password",
    // The visitor comes from their mail, so "strict" would lose it.
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
  });
  return response;
}
