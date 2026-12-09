import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";

import type { AppEnv } from "@/types/env";
import { BadRequestError } from "../errors/http-error";
import { hasExpectedImageSignature, IMAGE_TYPES } from "../lib/image-file";
import { requireAdmin } from "../middleware/auth";

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const MAX_MULTIPART_BYTES = MAX_UPLOAD_BYTES + 512 * 1024;

/** Logical R2 folders the client may target; anything else is rejected. */
const UPLOAD_FOLDERS = new Set(["goals", "tips"]);
const DEFAULT_FOLDER = "goals";

const adminUpload = new Hono<AppEnv>();

adminUpload.post(
  "/",
  requireAdmin,
  bodyLimit({
    maxSize: MAX_MULTIPART_BYTES,
    onError: (c) => c.json({ error: "La imagen no puede superar 2 MB" }, 413),
  }),
  async (c) => {
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      throw new BadRequestError("El cuerpo debe ser multipart/form-data");
    }

    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) {
      throw new BadRequestError("Falta el archivo de imagen");
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new BadRequestError("La imagen no puede superar 2 MB");
    }

    const extension = IMAGE_TYPES.get(file.type);
    if (!extension) {
      throw new BadRequestError("Formato no soportado (PNG, JPG, WebP o AVIF)");
    }

    const buffer = await file.arrayBuffer();
    if (!hasExpectedImageSignature(new Uint8Array(buffer), file.type)) {
      throw new BadRequestError(
        "El contenido no coincide con el formato declarado",
      );
    }

    const folderField = form.get("folder");
    const folder =
      typeof folderField === "string" && folderField
        ? folderField
        : DEFAULT_FOLDER;
    if (!UPLOAD_FOLDERS.has(folder)) {
      throw new BadRequestError("Carpeta no válida (goals o tips)");
    }

    // The server owns the key: never accept a path sent by the browser.
    const key = `${folder}/${crypto.randomUUID()}.${extension}`;
    const storage = c.get("r2");
    await storage.upload(key, buffer, file.type);

    // Local dev R2 is not reachable through the public bucket URL; serve it
    // from this Worker instead. Production keeps the direct R2/CDN URL.
    const origin = new URL(c.req.url);
    const isLocal = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(
      origin.hostname,
    );
    const url = isLocal ? `/api/media/images/${key}` : storage.getUrl(key);

    return c.json({ url, key }, 201);
  },
);

export default adminUpload;
