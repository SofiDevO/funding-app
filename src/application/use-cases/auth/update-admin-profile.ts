import type { AuthAccount, AuthRepository } from "@/domain/interfaces/auth.repository";
import type { PasswordHasher } from "@/domain/interfaces/password-hasher";

export type UpdateAdminProfileResult =
  | { kind: "updated"; account: AuthAccount }
  | { kind: "not-found" }
  | { kind: "taken" }
  | { kind: "invalid-password" };

/** Updates an admin identity without treating it as a donor profile. */
export class UpdateAdminProfile {
  constructor(
    private readonly auth: AuthRepository,
    private readonly hasher: PasswordHasher,
  ) {}

  async execute(input: {
    id: string;
    username?: string;
    email?: string;
    profilePicture?: string | null;
    currentPassword?: string;
  }): Promise<UpdateAdminProfileResult> {
    const account = await this.auth.findAdminById(input.id);
    if (!account) return { kind: "not-found" };

    if (input.email !== undefined) {
      if (!input.currentPassword) return { kind: "invalid-password" };
      const valid = await this.hasher.verify(input.currentPassword, account.passwordHash);
      if (!valid) return { kind: "invalid-password" };
    }

    const taken = await this.auth.identifierTakenByOther(
      input.email ?? account.email,
      input.username ?? account.username,
      input.id,
    );
    if (taken) return { kind: "taken" };

    const updated = await this.auth.updateAdminProfile(input.id, {
      username: input.username,
      email: input.email,
      profilePicture: input.profilePicture,
    });
    return { kind: "updated", account: updated };
  }
}
