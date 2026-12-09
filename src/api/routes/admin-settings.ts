import { Hono } from "hono";
import type { AuthAccount } from "@/domain/interfaces/auth.repository";
import { ChangeAdminPassword } from "@/application/use-cases/auth/change-admin-password";
import { UpdateAdminProfile } from "@/application/use-cases/auth/update-admin-profile";
import { Pbkdf2PasswordHasher } from "@/infrastructure/auth/pbkdf2-password-hasher";
import { D1AuthRepository } from "@/infrastructure/database/auth.repository";
import { ConflictError, NotFoundError, UnauthorizedError } from "@/api/errors/http-error";
import { avatarUploadBodyLimit, uploadProfileAvatar } from "@/api/lib/avatar-upload";
import { isUniqueConstraintError } from "@/api/lib/d1-errors";
import { issueSession } from "@/api/lib/session";
import { requireAdmin, requireAuth } from "@/api/middleware/auth";
import { parseBody } from "@/api/middleware/validate";
import { changePasswordSchema, updateAdminProfileSchema } from "@/api/schemas/account-schema";
import type { AppEnv } from "@/types/env";

const settings = new Hono<AppEnv>();


function toPublicUser(account: AuthAccount) {
  return {
    id: account.id,
    username: account.username,
    email: account.email,
    profilePicture: account.profilePicture,
    role: account.role,
  };
}

settings.use("*", requireAuth, requireAdmin);

settings.get("/me", async (c) => {
  const account = await new D1AuthRepository(c.get("db")).findAdminById(c.get("user").id);
  if (!account) throw new NotFoundError("Cuenta de administrador no encontrada");
  return c.json({ user: toPublicUser(account) });
});

settings.patch("/profile", async (c) => {
  const body = await parseBody(c, updateAdminProfileSchema);
  const user = c.get("user");
  const repository = new D1AuthRepository(c.get("db"));

  let result;
  try {
    result = await new UpdateAdminProfile(repository, new Pbkdf2PasswordHasher()).execute({
      id: user.id,
      ...body,
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new ConflictError("Username o email ya están en uso");
    }
    throw error;
  }

  switch (result.kind) {
    case "updated":
      if (body.username !== undefined) {
        await issueSession(c, {
          id: result.account.id,
          username: result.account.username,
          role: result.account.role,
        });
      }
      return c.json({ user: toPublicUser(result.account) });
    case "not-found":
      throw new NotFoundError("Cuenta de administrador no encontrada");
    case "taken":
      throw new ConflictError("Username o email ya están en uso");
    case "invalid-password":
      throw new UnauthorizedError("Contraseña actual incorrecta");
  }
});

settings.patch("/password", async (c) => {
  const body = await parseBody(c, changePasswordSchema);
  const user = c.get("user");
  const result = await new ChangeAdminPassword(
    new D1AuthRepository(c.get("db")),
    new Pbkdf2PasswordHasher(),
  ).execute({ id: user.id, ...body });

  if (result.kind === "not-found") {
    throw new NotFoundError("Cuenta de administrador no encontrada");
  }
  if (result.kind === "invalid-password") {
    throw new UnauthorizedError("Contraseña actual incorrecta");
  }

  await issueSession(c, user);
  return c.body(null, 204);
});

settings.post("/avatar", avatarUploadBodyLimit, uploadProfileAvatar);

export default settings;
