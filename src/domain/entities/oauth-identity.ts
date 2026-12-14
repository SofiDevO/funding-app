/** External identity providers supported for donor accounts. */
export type OAuthProvider = "twitch" | "google";

/** Stable identity returned by an OAuth provider. */
export interface OAuthIdentity {
  /** Provider that owns the identity. */
  provider: OAuthProvider;
  /** Immutable provider-side id (never the mutable login or display name). */
  providerUserId: string;
  /** Login or display name at the time of linking; informational only. */
  providerLogin: string | null;
}

/** Marker prefix for accounts whose credentials live in an external provider. */
const OAUTH_ONLY_PREFIX = "oauth-only$";

/**
 * Builds a password hash that PBKDF2 can never verify.
 *
 * Accounts created through an OAuth provider have no local password: the
 * credential is managed by the provider. The marker keeps `password_hash`
 * NOT NULL (no table rebuild) while making the account detectable so the UI
 * can hide password actions.
 *
 * @param id - Unique value for this account, normally `crypto.randomUUID()`.
 * @returns A marked hash that never matches a real password.
 */
export function oauthOnlyPasswordHash(id: string): string {
  return `${OAUTH_ONLY_PREFIX}${id}`;
}

/** Returns true when the stored hash belongs to a passwordless OAuth account. */
export function isOAuthOnlyPasswordHash(hash: string): boolean {
  return hash.startsWith(OAUTH_ONLY_PREFIX);
}
