import { Hono } from "hono";
import { env } from "cloudflare:workers";
import type { AuthAccount } from "@/domain/interfaces/auth.repository";
import { ChangePassword } from "@/application/use-cases/auth/change-password";
import { UpdateProfile } from "@/application/use-cases/auth/update-profile";
import { Pbkdf2PasswordHasher } from "@/infrastructure/auth/pbkdf2-password-hasher";
import { D1AuthRepository } from "@/infrastructure/database/auth.repository";
import { D1MessageTriggerRepository } from "@/infrastructure/database/message-trigger.repository";
import { ConflictError, NotFoundError, UnauthorizedError } from "@/api/errors/http-error";
import { PublishStreamAlert } from "@/application/use-cases/obs/publish-stream-alert";
import { CloudflareAlertBroadcaster } from "@/infrastructure/realtime/cloudflare-alert-broadcaster";
import { avatarUploadBodyLimit, uploadProfileAvatar } from "@/api/lib/avatar-upload";
import { isUniqueConstraintError } from "@/api/lib/d1-errors";
import { issueSession } from "@/api/lib/session";
import { requireAuth, requireDonor } from "@/api/middleware/auth";
import { parseBody, parseParam } from "@/api/middleware/validate";
import {
  changePasswordSchema,
  messageTriggerDraftSchema,
  messageTriggerPaymentSchema,
  messageTriggerPublishSchema,
  updateProfileSchema,
} from "@/api/schemas/account-schema";
import type { AppEnv } from "@/types/env";
import { z } from "zod";

const account = new Hono<AppEnv>();

function toPublicUser(account: AuthAccount) {
  return {
    id: account.id,
    username: account.username,
    email: account.email,
    profilePicture: account.profilePicture,
    role: account.role,
  };
}

// These endpoints only operate on donor rows. The id always comes from the signed session.
account.use("*", requireAuth, requireDonor);

account.get("/me", async (c) => {
  const found = await new D1AuthRepository(c.get("db")).findById(c.get("user").id);
  if (!found) throw new NotFoundError("Cuenta no encontrada");
  return c.json({ user: toPublicUser(found) });
});

account.get("/message-triggers", async (c) => {
  const triggers = await new D1MessageTriggerRepository(c.get("db")).listForDonor(
    c.get("user").id,
  );
  c.header("Cache-Control", "no-store");
  return c.json({ triggers });
});

account.post("/message-triggers/reserve", async (c) => {
  const body = await parseBody(c, messageTriggerPaymentSchema);
  const donorId = c.get("user").id;
  const repository = new D1MessageTriggerRepository(c.get("db"));
  const trigger = await repository.findByPaymentForDonor(
    body.session_id,
    body.type === "tip" ? "tip" : "goal",
    donorId,
  );

  if (!trigger) throw new NotFoundError("Mensaje disponible no encontrado");
  if (trigger.status !== "available") {
    throw new ConflictError("Este mensaje ya fue utilizado");
  }

  const saved = await repository.saveDraft(trigger.id, donorId, body.message);
  if (!saved) throw new ConflictError("Este mensaje ya fue utilizado");

  c.header("Cache-Control", "no-store");
  return c.json({ success: true, triggerId: trigger.id, status: "available" });
});

account.patch("/message-triggers/:id", async (c) => {
  const id = parseParam(c, "id", z.string().trim().min(1).max(100));
  const body = await parseBody(c, messageTriggerDraftSchema);
  const donorId = c.get("user").id;
  const repository = new D1MessageTriggerRepository(c.get("db"));
  const trigger = await repository.findByIdForDonor(id, donorId);

  if (!trigger) throw new NotFoundError("Mensaje disponible no encontrado");
  if (trigger.status !== "available") {
    throw new ConflictError("Este mensaje ya fue utilizado");
  }

  const saved = await repository.saveDraft(id, donorId, body.message);
  if (!saved) throw new ConflictError("Este mensaje ya fue utilizado");

  c.header("Cache-Control", "no-store");
  return c.json({ success: true, triggerId: id, status: "available" });
});

account.post("/message-triggers/:id/publish", async (c) => {
  const id = parseParam(c, "id", z.string().trim().min(1).max(100));
  const body = await parseBody(c, messageTriggerPublishSchema);
  const donorId = c.get("user").id;
  const repository = new D1MessageTriggerRepository(c.get("db"));
  const trigger = await repository.findByIdForDonor(id, donorId);

  if (!trigger) throw new NotFoundError("Mensaje disponible no encontrado");
  if (trigger.status !== "available") {
    throw new ConflictError("Este mensaje ya fue utilizado");
  }

  const streamResult = body.destination === "stream"
    ? await new PublishStreamAlert(
        repository,
        new CloudflareAlertBroadcaster(env.OBS_BROADCASTER),
      ).execute({ trigger, message: body.message })
    : null;
  const updated = body.destination === "stream"
    ? streamResult?.published === true
    : await repository.publishToWall(id, donorId, body.message);
  if (!updated) throw new ConflictError("Este mensaje ya fue utilizado");

  c.header("Cache-Control", "no-store");
  return c.json({
    success: true,
    status: body.destination === "stream" ? "queued" : "wall_only",
    deliveredToStream: streamResult?.delivered ?? 0,
  });
});

account.patch("/profile", async (c) => {
  const body = await parseBody(c, updateProfileSchema);
  const user = c.get("user");
  const repository = new D1AuthRepository(c.get("db"));

  let result;
  try {
    result = await new UpdateProfile(repository, new Pbkdf2PasswordHasher()).execute({
      id: user.id,
      ...body,
    });
  } catch (error) {
    // A concurrent write may win after the pre-check, so map D1 UNIQUE to 409 too.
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
      throw new NotFoundError("Cuenta no encontrada");
    case "taken":
      throw new ConflictError("Username o email ya están en uso");
    case "invalid-password":
      throw new UnauthorizedError("Contraseña actual incorrecta");
  }
});

account.patch("/password", async (c) => {
  const body = await parseBody(c, changePasswordSchema);
  const user = c.get("user");
  const result = await new ChangePassword(
    new D1AuthRepository(c.get("db")),
    new Pbkdf2PasswordHasher(),
  ).execute({ id: user.id, ...body });

  if (result.kind === "not-found") throw new NotFoundError("Cuenta no encontrada");
  if (result.kind === "invalid-password") {
    throw new UnauthorizedError("Contraseña actual incorrecta");
  }

  // Refresh this browser's stateless JWT; other valid tokens remain until expiry.
  await issueSession(c, user);
  return c.body(null, 204);
});

account.post("/avatar", avatarUploadBodyLimit, uploadProfileAvatar);

export default account;
