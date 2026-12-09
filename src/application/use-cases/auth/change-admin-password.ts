import type { AuthRepository } from "@/domain/interfaces/auth.repository";
import type { PasswordHasher } from "@/domain/interfaces/password-hasher";

export type ChangeAdminPasswordResult =
  | { kind: "updated" }
  | { kind: "not-found" }
  | { kind: "invalid-password" };

/** Verifies and replaces the administrator password hash. */
export class ChangeAdminPassword {
  constructor(
    private readonly auth: AuthRepository,
    private readonly hasher: PasswordHasher,
  ) {}

  async execute(input: {
    id: string;
    currentPassword: string;
    newPassword: string;
  }): Promise<ChangeAdminPasswordResult> {
    const account = await this.auth.findAdminById(input.id);
    if (!account) return { kind: "not-found" };

    const valid = await this.hasher.verify(input.currentPassword, account.passwordHash);
    if (!valid) return { kind: "invalid-password" };

    const passwordHash = await this.hasher.hash(input.newPassword);
    await this.auth.updateAdminPassword(input.id, passwordHash);
    return { kind: "updated" };
  }
}
