import type {
  AuthAccount,
  AuthRepository,
} from "@/domain/interfaces/auth.repository";
import type { OAuthAccountRepository } from "@/domain/interfaces/oauth-account.repository";
import {
  noEmailPlaceholder,
  oauthOnlyPasswordHash,
  type OAuthIdentity,
  type OAuthProvider,
} from "@/domain/entities/oauth-identity";

/** Identity mapped from a provider callback into application terms. */
export interface ExternalIdentityInput {
  provider: OAuthProvider;
  providerUserId: string;
  providerLogin: string;
  /** Provider email, or `null` when it was not returned. */
  email: string | null;
  /** Public avatar URL, or `null` when the provider has none. */
  profileImageUrl: string | null;
}

export type ExternalLoginResult =
  | { kind: "authenticated"; account: AuthAccount }
  /** The provider email already belongs to an account: never auto-link. */
  | { kind: "email-taken" }
  /** Every derived username was taken. */
  | { kind: "username-taken" };

const MAX_USERNAME_ATTEMPTS = 5;
const MAX_USERNAME_LENGTH = 30;
const USERNAME_PATTERN = /^[a-z0-9_.-]{3,30}$/;

/**
 * Signs a donor in through an external provider, creating the local account on
 * first login.
 *
 * The provider identity is the account key; email is only used to refuse a
 * silent takeover of an existing account. Accounts created here have no local
 * password: the credential stays with the provider.
 */
export class LoginWithTwitch {
  constructor(
    private readonly auth: AuthRepository,
    private readonly oauth: OAuthAccountRepository,
  ) {}

  async execute(input: ExternalIdentityInput): Promise<ExternalLoginResult> {
    const identity: OAuthIdentity = {
      provider: input.provider,
      providerUserId: input.providerUserId,
      providerLogin: input.providerLogin,
    };

    // Returning identity: reuse the linked donor, never create a second one.
    const linkedUserId = await this.oauth.findUserId(identity);
    if (linkedUserId) {
      const account = await this.auth.findById(linkedUserId);
      if (!account) {
        throw new Error(`OAuth identity points to missing donor ${linkedUserId}`);
      }
      await this.oauth.link(account.id, identity);
      return { kind: "authenticated", account };
    }

    const providerEmail = input.email?.trim().toLowerCase() || null;
    const email =
      providerEmail ??
      noEmailPlaceholder(input.provider, input.providerUserId);

    // A provider email is not proof of ownership: if it already belongs to an
    // account, ask the person to sign in there and connect the provider from
    // settings instead of merging accounts silently.
    if (providerEmail) {
      const existing = await this.auth.findByIdentifier(providerEmail);
      if (existing) return { kind: "email-taken" };
    }

    const base = normalizeUsername(input.providerLogin, input.providerUserId);
    for (let attempt = 0; attempt < MAX_USERNAME_ATTEMPTS; attempt++) {
      const suffix = attempt === 0 ? "" : `-${attempt + 1}`;
      const username = `${base.slice(0, MAX_USERNAME_LENGTH - suffix.length)}${suffix}`;

      if (await this.auth.emailOrUsernameTaken(email, username)) continue;

      // The UNIQUE constraints remain the final guard; a concurrent first login
      // can still collide and surface as a persistence error.
      const account = await this.auth.createDonor({
        email,
        username,
        passwordHash: oauthOnlyPasswordHash(crypto.randomUUID()),
        profilePicture: input.profileImageUrl,
      });
      await this.oauth.link(account.id, identity);
      return { kind: "authenticated", account };
    }

    return { kind: "username-taken" };
  }
}

/**
 * Turns a provider login into a valid funding-app username.
 *
 * The provider login is mutable and may not fit the local format, so invalid
 * values fall back to a value derived from the immutable provider id.
 */
function normalizeUsername(login: string, providerUserId: string): string {
  const candidate = login.trim().toLowerCase();
  if (USERNAME_PATTERN.test(candidate)) return candidate;

  const id = providerUserId.replace(/[^a-z0-9]/gi, "").toLowerCase();
  return `user-${id}`.slice(0, MAX_USERNAME_LENGTH);
}
