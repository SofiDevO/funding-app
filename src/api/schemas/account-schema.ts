import { z } from "zod";

export const usernameSchema = z
  .string()
  .trim()
  .min(3)
  .max(30)
  .regex(/^[a-zA-Z0-9_.-]+$/, "Solo letras, nmeros, punto, guión y guión bajo");

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

const profilePictureSchema = z
  .string()
  .max(2048)
  .refine(
    (value) =>
      z.url().safeParse(value).success ||
      /^\/api\/media\/avatars\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:png|jpg|webp|avif)$/i.test(value),
    "La foto debe ser una URL válida",
  );

export const updateProfileSchema = z
  .object({
    username: usernameSchema.optional(),
    email: emailSchema.optional(),
    profilePicture: profilePictureSchema.nullable().optional(),
    currentPassword: z.string().min(8).max(128).optional(),
  })
  .refine(
    (value) =>
      value.username !== undefined ||
      value.email !== undefined ||
      value.profilePicture !== undefined,
    "Al menos un campo del perfil es requerido",
  );

// Admin profiles use their own persisted profile_picture column.
export const updateAdminProfileSchema = z
  .object({
    username: usernameSchema.optional(),
    email: emailSchema.optional(),
    profilePicture: profilePictureSchema.nullable().optional(),
    currentPassword: z.string().min(8).max(128).optional(),
  })
  .refine(
    (value) =>
      value.username !== undefined ||
      value.email !== undefined ||
      value.profilePicture !== undefined,
    "Al menos un campo del perfil es requerido",
  );

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(8).max(128),
    newPassword: z.string().min(8).max(128),
  })
  .refine((value) => value.currentPassword !== value.newPassword, {
    message: "La contraseña nueva debe ser distinta de la actual",
  });

export const messageTriggerPaymentSchema = z.object({
  session_id: z.string().min(1).max(255),
  type: z.enum(["donation", "tip"]).default("donation"),
  message: z.string().trim().min(1).max(500),
});

export const messageTriggerPublishSchema = z.object({
  message: z.string().trim().min(1).max(500),
  destination: z.enum(["wall", "stream"]).default("wall"),
});

export const messageTriggerDraftSchema = z.object({
  message: z.string().trim().min(1).max(500),
});
