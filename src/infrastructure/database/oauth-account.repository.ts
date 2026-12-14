import type { OAuthAccountRepository } from "@/domain/interfaces/oauth-account.repository";
import type { OAuthIdentity, OAuthProvider } from "@/domain/entities/oauth-identity";
import { executeQuery, executeSingle } from "./d1-connection";

/** D1 implementation of the external identity links used by donor accounts. */
export class D1OAuthAccountRepository implements OAuthAccountRepository {
  constructor(private readonly db: D1Database) {}

  async findUserId(identity: OAuthIdentity): Promise<string | null> {
    const row = await executeSingle<{ userId: string }>(
      this.db,
      `SELECT user_id AS userId FROM oauth_accounts
        WHERE provider = ? AND provider_user_id = ? LIMIT 1`,
      [identity.provider, identity.providerUserId],
    );
    return row?.userId ?? null;
  }

  async link(userId: string, identity: OAuthIdentity): Promise<void> {
    // Never reassign an existing identity to another account: on conflict only
    // the informational login is refreshed.
    await this.db
      .prepare(
        `INSERT INTO oauth_accounts (provider, provider_user_id, user_id, provider_login)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(provider, provider_user_id)
         DO UPDATE SET provider_login = excluded.provider_login`,
      )
      .bind(identity.provider, identity.providerUserId, userId, identity.providerLogin)
      .run();
  }

  async listProvidersByUser(userId: string): Promise<OAuthProvider[]> {
    const rows = await executeQuery<{ provider: OAuthProvider }>(
      this.db,
      `SELECT provider FROM oauth_accounts WHERE user_id = ? ORDER BY created_at`,
      [userId],
    );
    return rows.map((row) => row.provider);
  }
}
