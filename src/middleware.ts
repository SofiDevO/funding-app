import { defineMiddleware } from "astro/middleware";
import { env } from "cloudflare:workers";
import { getDB } from "./infrastructure/database/d1-connection";
import { R2Storage } from "./infrastructure/storage/R2-storage";

export const onRequest = defineMiddleware(async (context, next) => {
  const workerEnv = env as Cloudflare.Env;

  context.locals.db = getDB({ env: workerEnv });
  context.locals.r2 = new R2Storage(workerEnv.R2_BUCKET, workerEnv.R2_PUBLIC_URL);

  return next();
});
