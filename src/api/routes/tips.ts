import { Hono } from "hono";

import type { AppEnv } from "@/types/env";
import { GetTips } from "@/application/use-cases/tips/get";
import { D1TipRepository } from "@/infrastructure/database/tip.repository";

const tips = new Hono<AppEnv>();

tips.get("/", async (c) => {
  const list = await new GetTips(new D1TipRepository(c.get("db"))).execute();
  c.header("Cache-Control", "public, max-age=30");
  return c.json({ tips: list });
});

export default tips;
