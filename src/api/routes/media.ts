import { Hono } from "hono";
import type { AppEnv } from "@/types/env";

const media = new Hono<AppEnv>();

const AVATAR_FILE = /^[0-9a-f-]{36}\.(?:png|jpg|webp|avif)$/i;
const AVATAR_USER_ID = /^[0-9a-f-]{36}$/i;
const IMAGE_FILE = /^[0-9a-f-]{36}\.(?:png|jpg|jpeg|webp|avif)$/i;
const IMAGE_FOLDERS = new Set(["goals", "tips"]);

/** Serves goal/tip uploads from the bound bucket (used by local dev URLs). */
media.get("/images/:folder/:fileName", async (c) => {
  const { folder, fileName } = c.req.param();
  if (!IMAGE_FOLDERS.has(folder) || !IMAGE_FILE.test(fileName)) {
    return c.json({ error: "Imagen no encontrada" }, 404);
  }

  const object = await c.get("r2").get(`${folder}/${fileName}`);
  if (!object) return c.json({ error: "Imagen no encontrada" }, 404);

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("Content-Type", object.httpMetadata?.contentType ?? "application/octet-stream");
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("X-Content-Type-Options", "nosniff");
  if (object.httpEtag) headers.set("ETag", object.httpEtag);

  return new Response(object.body, { headers });
});

/** Public profile images are served from the bound bucket so local R2 works too. */
media.get("/avatars/:userId/:fileName", async (c) => {
  const { userId, fileName } = c.req.param();
  if (!AVATAR_USER_ID.test(userId) || !AVATAR_FILE.test(fileName)) {
    return c.json({ error: "Avatar no encontrado" }, 404);
  }

  const object = await c.get("r2").get(`avatars/${userId}/${fileName}`);
  if (!object) return c.json({ error: "Avatar no encontrado" }, 404);

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("Content-Type", object.httpMetadata?.contentType ?? "application/octet-stream");
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("X-Content-Type-Options", "nosniff");
  if (object.httpEtag) headers.set("ETag", object.httpEtag);

  return new Response(object.body, { headers });
});

export default media;
