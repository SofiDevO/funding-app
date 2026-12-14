import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

import type { AuthAccount } from "@/domain/interfaces/auth.repository";
import type { AppEnv } from "@/types/env";
import { D1AuthRepository } from "@/infrastructure/database/auth.repository";
import { D1OAuthAccountRepository } from "@/infrastructure/database/oauth-account.repository";
import { Pbkdf2PasswordHasher } from "@/infrastructure/auth/pbkdf2-password-hasher";
import {
  buildTwitchAuthorizeUrl,
  exchangeTwitchCode,
  fetchTwitchIdentity,
} from "@/infrastructure/auth/twitch-oauth";
import { AUTH_COOKIE, requireAuth } from "../middleware/auth";
import { parseBody } from "../middleware/validate";
import { loginSchema, registerSchema } from "../schemas/auth-schema";
import {  UnauthorizedError } from "../errors/http-error";
import { LoginUser } from "@/application/use-cases/auth/login-user";
import { RegisterDonor } from "@/application/use-cases/auth/register-donor";
import { LoginWithTwitch } from "@/application/use-cases/auth/login-with-twitch";
import { issueSession } from "@/api/lib/session";

const auth = new Hono<AppEnv>();

// Short-lived CSRF value for the Twitch authorization-code flow. Scoped to the
// callback path so it is never sent to the rest of the API.
const TWITCH_STATE_COOKIE = "twitch_oauth_state";
const TWITCH_STATE_PATH = "/api/auth/twitch";
const TWITCH_STATE_TTL_SECONDS = 600;
const TWITCH_CALLBACK_PATH = "/api/auth/twitch/callback";

/** Exact callback URI registered in the Twitch console for this request origin. */
function twitchCallbackUri(c: { req: { url: string } }): string {
  return new URL(TWITCH_CALLBACK_PATH, c.req.url).toString();
}

/**
 * Compares two short secrets without early exit.
 *
 * `state` is unpredictable, but a constant-time compare avoids leaking a
 * matching prefix through timing.
 */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function toPublicUser(account: AuthAccount) {
  return {
    id: account.id,
    username: account.username,
    email: account.email,
    role: account.role,
    profilePicture: account.profilePicture,
  };
}

auth.post("/register", async (c)=>{
    const body = await parseBody(c, registerSchema);
    const result = await new RegisterDonor(
        new D1AuthRepository(c.get("db")),
        new Pbkdf2PasswordHasher(),
    ) .execute(body);
    if (result.kind === "taken") throw new UnauthorizedError("Invalid credentials");
    const token = await issueSession(c, result.account);
    return c.json({ token, user: toPublicUser(result.account) });
});

auth.post("/login", async (c) => {
  const body = await parseBody(c, loginSchema);
  const result = await new LoginUser(
    new D1AuthRepository(c.get("db")),
    new Pbkdf2PasswordHasher(),
  ).execute(body);

  if (result.kind === "invalid") {
    throw new UnauthorizedError("Invalid credentials");
  }

  const token = await issueSession(c, result.account);
  return c.json({ token, user: toPublicUser(result.account) });
});

// Starts the Twitch donor login. This is a browser navigation, so it responds
// with a redirect instead of JSON.
auth.get("/twitch", (c) => {
  const state = crypto.randomUUID();
  setCookie(c, TWITCH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "Lax",
    path: TWITCH_STATE_PATH,
    maxAge: TWITCH_STATE_TTL_SECONDS,
    secure: new URL(c.req.url).protocol === "https:",
  });
  return c.redirect(
    buildTwitchAuthorizeUrl({ redirectUri: twitchCallbackUri(c), state }),
  );
});

// Handles the Twitch redirect: validates CSRF state, reads the identity, and
// issues the same JWT session as password login.
auth.get("/twitch/callback", async (c) => {
  const state = c.req.query("state");
  const code = c.req.query("code");
  const providerError = c.req.query("error");
  const expectedState = getCookie(c, TWITCH_STATE_COOKIE);
  deleteCookie(c, TWITCH_STATE_COOKIE, { path: TWITCH_STATE_PATH });

  if (
    providerError ||
    !code ||
    !state ||
    !expectedState ||
    !safeEqual(state, expectedState)
  ) {
    return c.redirect("/login?error=twitch");
  }

  try {
    const accessToken = await exchangeTwitchCode({
      code,
      redirectUri: twitchCallbackUri(c),
    });
    const identity = await fetchTwitchIdentity(accessToken);
    const result = await new LoginWithTwitch(
      new D1AuthRepository(c.get("db")),
      new D1OAuthAccountRepository(c.get("db")),
    ).execute({
      provider: "twitch",
      providerUserId: identity.providerUserId,
      providerLogin: identity.providerLogin,
      email: identity.email,
      profileImageUrl: identity.profileImageUrl,
    });

    if (result.kind === "email-taken") {
      return c.redirect("/login?error=email-taken");
    }
    if (result.kind === "username-taken") {
      return c.redirect("/login?error=username-taken");
    }

    await issueSession(c, result.account);
    return c.redirect("/dashboard");
  } catch (cause) {
    console.error("Twitch login failed", cause);
    return c.redirect("/login?error=twitch");
  }
});

auth.get("/me", requireAuth, (c)=> c.json({user: c.get("user")}));

auth.post("/logout", (c)=>{
    deleteCookie(c, AUTH_COOKIE, {path:"/"});
    return c.body(null, 204);
});

export default auth;
