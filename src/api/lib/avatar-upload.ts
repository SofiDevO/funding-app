import { bodyLimit } from "hono/body-limit";
import type { Context } from "hono";
import type { AppEnv } from "@/types/env";
import { BadRequestError } from "@/api/errors/http-error";
import { hasExpectedImageSignature, IMAGE_TYPES } from "@/api/lib/image-file";

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const MAX_MULTIPART_BYTES = MAX_AVATAR_BYTES + 512 * 1024;

/** Caps parsing work before the multipart file is materialized in memory. */
export const avatarUploadBodyLimit = bodyLimit({
  maxSize: MAX_MULTIPART_BYTES,
  onError: (c) => c.json({ error: "El avatar no puede superar 2 MB" }, 413),
});

/** Uploads the authenticated profile owner's avatar and returns its public URL. */
export async function uploadProfileAvatar(c: Context<AppEnv>) {
  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    throw new BadRequestError("El cuerpo debe ser multipart/form-data");
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    throw new BadRequestError("Falta el archivo de avatar");
  }
  if (file.size > MAX_AVATAR_BYTES) {
    throw new BadRequestError("El avatar no puede superar 2 MB");
  }

  const extension = IMAGE_TYPES.get(file.type);
  if (!extension) {
    throw new BadRequestError("Formato no soportado (PNG, JPG, WebP o AVIF)");
  }

  const buffer = await file.arrayBuffer();
  if (!hasExpectedImageSignature(new Uint8Array(buffer), file.type)) {
    throw new BadRequestError("El contenido no coincide con el formato declarado");
  }

  const user = c.get("user");
  const key = `avatars/${user.id}/${crypto.randomUUID()}.${extension}`;
  const storage = c.get("r2");
  await storage.upload(key, buffer, file.type);
  return c.json({ url: `/api/media/${key}`, key }, 201);
}
