import type { AuthAccount, AuthRepository } from "@/domain/interfaces/auth.repository";
import type { PasswordHasher } from "@/domain/interfaces/password-hasher";

/** Results are explicit so the HTTP layer can map domain outcomes to status codes. */
export type UpdateProfileResult =
  | { kind: "updated"; account: AuthAccount }
  | { kind: "not-found" }
  | { kind: "taken" }
  | { kind: "invalid-password" };

/** Coordinates donor profile rules without depending on Hono or D1. */
export class UpdateProfile {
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
  }): Promise<UpdateProfileResult> {
    const account = await this.auth.findById(input.id);
    if (!account) return { kind: "not-found" };

    // Email is a login identifier, so changing it requires proof of possession.
    if (input.email !== undefined) {
      if (!input.currentPassword) return { kind: "invalid-password" };
      const valid = await this.hasher.verify(input.currentPassword, account.passwordHash);
      if (!valid) return { kind: "invalid-password" };
    }

    // Check the complete resolved pair so each lookup is simple and null-free.
    const taken = await this.auth.identifierTakenByOther(
      input.email ?? account.email,
      input.username ?? account.username,
      input.id,
    );
    if (taken) return { kind: "taken" };

    const updated = await this.auth.updateDonorProfile(input.id, {
      username: input.username,
      email: input.email,
      profilePicture: input.profilePicture,
    });
    return { kind: "updated", account: updated };
  }
}
