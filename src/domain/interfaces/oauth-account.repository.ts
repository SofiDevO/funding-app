import type { OAuthIdentity, OAuthProvider } from "@/domain/entities/oauth-identity";

/**
 * Persistence contract linking external identities to donor accounts.
 *
 * An identity is unique per provider: the same person can link Twitch and
 * Google to one donor, but one provider identity must never move between
 * donors.
 */
export interface OAuthAccountRepository {
  /**
   * Finds the donor already linked to an external identity.
   *
   * @param identity - Provider and immutable provider-side id.
   * @returns The donor id, or `null` when the identity has never signed in.
   */
  findUserId(identity: OAuthIdentity): Promise<string | null>;

  /**
   * Links an identity to a donor.
   *
   * Implementations must not reassign an existing identity to another donor;
   * only informational fields such as the provider login may be refreshed.
   *
   * @param userId - Donor that owns the identity.
   * @param identity - Provider identity to persist.
   */
  link(userId: string, identity: OAuthIdentity): Promise<void>;

  /**
   * Lists the providers linked to a donor.
   *
   * @param userId - Donor id from the authenticated session.
   * @returns Linked provider names, oldest link first.
   */
  listProvidersByUser(userId: string): Promise<OAuthProvider[]>;
}
