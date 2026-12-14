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

/** Domain reserved for accounts that have not provided a real email yet. */
const NO_EMAIL_DOMAIN = "no-email.funding.sofidev.top";

/**
 * Builds the deterministic placeholder email used when a provider does not
 * return one.
 *
 * `users.email` is UNIQUE NOT NULL, so the placeholder keeps the account
 * insertable without inventing a shared value. It is never routable and must
 * be replaced from settings before email features are enabled.
 */
export function noEmailPlaceholder(
  provider: OAuthProvider,
  providerUserId: string,
): string {
  return `${provider}+${providerUserId}@${NO_EMAIL_DOMAIN}`;
}

/** Returns true when the account still has no real email. */
export function isNoEmailPlaceholder(email: string): boolean {
  return email.endsWith(`@${NO_EMAIL_DOMAIN}`);
}
