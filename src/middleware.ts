import { defineMiddleware } from "astro/middleware";
import { env } from "cloudflare:workers";
import { getDB } from "./infrastructure/database/d1-connection";
import { R2Storage } from "./infrastructure/storage/R2-storage";
import { AUTH_COOKIE } from "./api/middleware/auth";
import { verifyAuthToken } from "./infrastructure/auth/jwt";


export const onRequest = defineMiddleware(async (context, next) => {
  const workerEnv = env as Cloudflare.Env;

  context.locals.db = getDB({ env: workerEnv });
  context.locals.r2 = new R2Storage(workerEnv.R2_BUCKET, workerEnv.R2_PUBLIC_URL);

  const token =  context.cookies.get(AUTH_COOKIE)?.value;
  context.locals.user = token ? await verifyAuthToken(token) : null;

  const isAdminRoute = context.url.pathname === "/admin" || context.url.pathname.startsWith("/admin/");
  if (isAdminRoute) {
    if (!context.locals.user) return context.redirect("/login");
    if (context.locals.user.role !== "admin") return context.redirect("/dashboard");
  }
  return next();
});
