import type { AuthRepository } from "@/domain/interfaces/auth.repository";
import type { PasswordHasher } from "@/domain/interfaces/password-hasher";

export type ChangePasswordResult =
  | { kind: "updated" }
  | { kind: "not-found" }
  | { kind: "invalid-password" };

/** Verifies the current credential and persists only a newly generated hash. */
export class ChangePassword {
  constructor(
    private readonly auth: AuthRepository,
    private readonly hasher: PasswordHasher,
  ) {}

  async execute(input: {
    id: string;
    currentPassword: string;
    newPassword: string;
  }): Promise<ChangePasswordResult> {
    const account = await this.auth.findById(input.id);
    if (!account) return { kind: "not-found" };

    const valid = await this.hasher.verify(input.currentPassword, account.passwordHash);
    if (!valid) return { kind: "invalid-password" };

    const passwordHash = await this.hasher.hash(input.newPassword);
    await this.auth.updateDonorPassword(input.id, passwordHash);
    return { kind: "updated" };
  }
}
