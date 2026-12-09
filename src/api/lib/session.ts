import type { Context } from "hono";
import { setCookie } from "hono/cookie";
import { AUTH_COOKIE } from "@/api/middleware/auth";
import { AUTH_TOKEN_TTL_SECONDS, signAuthToken } from "@/infrastructure/auth/jwt";
import type { AppEnv, AuthUser } from "@/types/env";

/** Issues the project's httpOnly auth cookie for an already authenticated identity. */
export async function issueSession(c: Context<AppEnv>, user: AuthUser): Promise<string> {
  const token = await signAuthToken(user);
  setCookie(c, AUTH_COOKIE, token, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    maxAge: AUTH_TOKEN_TTL_SECONDS,
    secure: new URL(c.req.url).protocol === "https:",
  });
  return token;
}
