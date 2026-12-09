import { Hono } from 'hono';
import { logger } from 'hono/logger';
import { cors } from 'hono/cors';
import { actions, middleware, pages, i18n, sessions } from 'astro/hono';
import { env } from 'cloudflare:workers';

import { getDB } from "./infrastructure/database/d1-connection"
import { R2Storage } from "./infrastructure/storage/R2-storage"


import type { AppEnv } from "./types/env";
import { HttpError } from "./api/errors/http-error";


// import testRoutes from "@/api/routes/test"
import goalsRoutes from "@/api/routes/goals";
import authRoutes from './api/routes/auth';
import twitchRoutes from "@/api/routes/twitch";
import statsRoutes from "@/api/routes/stats";
import donationsRoutes from "@/api/routes/donation";
import messagesRoutes from "@/api/routes/messages";
import webhooksRoutes from "@/api/routes/webhooks";
import accountRoutes from "@/api/routes/account";
import adminSettingsRoutes from "@/api/routes/admin-settings";
import adminUploadRoutes from "@/api/routes/admin-upload";
import mediaRoutes from "@/api/routes/media";
import adminTipsRoutes from "@/api/routes/admin-tips";
import tipsRoutes from "@/api/routes/tips";
import obsRoutes from "@/api/routes/obs";

const app = new Hono<AppEnv>();
const workerEnv = env as Cloudflare.Env;

app.use('*', logger());
app.use('/api/*', cors());

app.use("/*", async (c, next) => {
  c.set("db", getDB({ env }))
  c.set("r2", new R2Storage(workerEnv.R2_BUCKET, workerEnv.R2_PUBLIC_URL))
  await next()
});

app.onError((err,c)=>{
  console.error(err);
  if (err instanceof HttpError) {
    return c.json({error: err.message}, err.httpCode);
  }
  return c.json({error:"Internal Server Error"}, 500);
})

app.notFound((c) => {
  return c.json({ error: 'Not Found' }, 404);
})


// app.route("/api/test", testRoutes);
app.route("/api/goals", goalsRoutes);
app.route("/api/auth", authRoutes);
app.route("/api/account", accountRoutes);
app.route("/api/admin/settings", adminSettingsRoutes);
app.route("/api/admin/upload", adminUploadRoutes);
app.route("/api/admin/tips", adminTipsRoutes);
app.route("/api/tips", tipsRoutes);
app.route("/api/media", mediaRoutes);
app.route("/api/twitch", twitchRoutes);
app.route("/api/stats", statsRoutes);
app.route("/api/donations", donationsRoutes);
app.route("/api/webhooks", webhooksRoutes);
app.route("/api/obs", obsRoutes);
// Thank-you message endpoint
app.route("/api", messagesRoutes);
app.use(sessions());
app.use(actions());
app.use(middleware());
app.use(pages());
app.use(i18n());

export default app;
