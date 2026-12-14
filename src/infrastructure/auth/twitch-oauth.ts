import { env } from "cloudflare:workers";
import { z } from "zod";

import {
  TWITCH_HELIX_BASE_URL,
  TWITCH_TOKEN_ENDPOINT,
} from "@/lib/twitch";

const TWITCH_AUTHORIZE_ENDPOINT = "https://id.twitch.tv/oauth2/authorize";
const OAUTH_REQUEST_TIMEOUT_MS = 10_000;
const TWITCH_LOGIN_SCOPE = "user:read:email";

// Twitch returns the authorization-code grant as form data:
// access_token, refresh_token, expires_in, scope, token_type.
// Only the fields consumed here are validated; Zod strips the rest.
const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.int().positive(),
});

// Helix omits `email` when the token lacks the email scope or the user has not
// verified it, so both optional fields default to an empty value.
const identityResponseSchema = z.object({
  data: z
    .array(
      z.object({
        id: z.string().min(1),
        login: z.string().min(1),
        display_name: z.string().min(1),
        email: z.string().optional(),
        profile_image_url: z.string().optional(),
      }),
    )
    .min(1),
});

/** Identity consumed from Twitch after a successful authorization-code flow. */
export interface TwitchIdentity {
  /** Immutable numeric Twitch id; the account key. */
  providerUserId: string;
  /** Mutable Twitch login; informational only. */
  providerLogin: string;
  /** Public display name at the time of login. */
  displayName: string;
  /** Twitch email, or `null` when it was not returned. */
  email: string | null;
  /** Avatar URL served by Twitch, or `null` when missing. */
  profileImageUrl: string | null;
}

/**
 * Reads Twitch OAuth credentials lazily so importing this module never depends
 * on the isolate's binding state.
 *
 * @throws If either credential is missing.
 */
function requireCredentials(): { clientId: string; clientSecret: string } {
  const clientId = env.TWITCH_CLIENT_ID;
  const clientSecret = env.TWITCH_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error(
      "Twitch credentials are not configured: missing TWITCH_CLIENT_ID or TWITCH_CLIENT_SECRET",
    );
  }
  return { clientId, clientSecret };
}

/**
 * Builds the Twitch authorization URL for the donor login flow.
 *
 * The caller is responsible for creating `state`, storing it in a short-lived
 * httpOnly cookie, and comparing it in the callback.
 *
 * @param input.redirectUri - Exact callback URI registered in the Twitch console.
 * @param input.state - Unpredictable CSRF value echoed back by Twitch.
 * @returns Absolute URL to redirect the browser to.
 */
export function buildTwitchAuthorizeUrl(input: {
  redirectUri: string;
  state: string;
}): string {
  const { clientId } = requireCredentials();
  const url = new URL(TWITCH_AUTHORIZE_ENDPOINT);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", TWITCH_LOGIN_SCOPE);
  url.searchParams.set("state", input.state);
  return url.toString();
}

/**
 * Exchanges an authorization code for a Twitch user access token.
 *
 * The refresh token is intentionally discarded: donor login only needs the
 * identity once and never acts on the user's behalf afterwards.
 *
 * @param input.code - `code` query parameter received in the callback.
 * @param input.redirectUri - The same URI used to request the code.
 * @returns A short-lived user access token.
 * @throws If credentials are missing, Twitch rejects the code, the request
 * times out, or the response shape is invalid.
 */
export async function exchangeTwitchCode(input: {
  code: string;
  redirectUri: string;
}): Promise<string> {
  const { clientId, clientSecret } = requireCredentials();

  // OAuth2 requires form encoding, not JSON.
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code: input.code,
    grant_type: "authorization_code",
    redirect_uri: input.redirectUri,
  });

  let response: Response;
  try {
    response = await fetch(TWITCH_TOKEN_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body,
      signal: AbortSignal.timeout(OAUTH_REQUEST_TIMEOUT_MS),
    });
  } catch (cause) {
    throw new Error("Twitch code exchange failed: network error or timeout", {
      cause,
    });
  }

  if (!response.ok) {
    throw new Error(`Twitch code exchange failed with status ${response.status}`);
  }

  const payload = await readJson(response, "Twitch code exchange");
  const parsed = tokenResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error("Twitch returned an invalid token response", {
      cause: parsed.error,
    });
  }

  return parsed.data.access_token;
}

/**
 * Reads the authorized user's Twitch identity from Helix.
 *
 * @param accessToken - User access token obtained from {@link exchangeTwitchCode}.
 * @returns The immutable id plus the public profile fields.
 * @throws If the request fails, times out, or Twitch returns no user.
 */
export async function fetchTwitchIdentity(
  accessToken: string,
): Promise<TwitchIdentity> {
  const { clientId } = requireCredentials();
  const url = `${TWITCH_HELIX_BASE_URL}/users`;

  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        "Client-Id": clientId,
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(OAUTH_REQUEST_TIMEOUT_MS),
    });
  } catch (cause) {
    throw new Error("Twitch identity request failed: network error or timeout", {
      cause,
    });
  }

  if (!response.ok) {
    throw new Error(
      `Twitch identity request failed with status ${response.status}`,
    );
  }

  const payload = await readJson(response, "Twitch identity");
  const parsed = identityResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error("Twitch returned an invalid identity response", {
      cause: parsed.error,
    });
  }

  const user = parsed.data.data[0];
  return {
    providerUserId: user.id,
    providerLogin: user.login,
    displayName: user.display_name,
    email: user.email && user.email.length > 0 ? user.email : null,
    profileImageUrl:
      user.profile_image_url && user.profile_image_url.length > 0
        ? user.profile_image_url
        : null,
  };
}

/**
 * Reads a response body as JSON, preserving the parse error as the cause of a
 * domain-specific error.
 */
async function readJson(response: Response, context: string): Promise<unknown> {
  try {
    return await response.json();
  } catch (cause) {
    throw new Error(`${context} response was not valid JSON`, { cause });
  }
}
