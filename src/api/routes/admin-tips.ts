import { Hono } from "hono";
import { z } from "zod";

import type { AppEnv } from "@/types/env";
import { CreateTip } from "@/application/use-cases/tips/create";
import { DeleteTip } from "@/application/use-cases/tips/delete";
import { GetAdminTips } from "@/application/use-cases/tips/get-admin";
import { UpdateTip } from "@/application/use-cases/tips/update";
import { D1TipRepository } from "@/infrastructure/database/tip.repository";
import { ConflictError, NotFoundError } from "../errors/http-error";
import { requireAdmin } from "../middleware/auth";
import { parseBody, parseParam } from "../middleware/validate";
import { tipSchema, tipUpdateSchema } from "../schemas/tip-schema";

const adminTips = new Hono<AppEnv>();

// All inventory operations require an admin before parsing input or querying D1.
adminTips.use("*", requireAdmin);

adminTips.get("/", async (c) => {
  c.header("Cache-Control", "no-store");
  const tips = await new GetAdminTips(
    new D1TipRepository(c.get("db")),
  ).execute();
  return c.json({ tips });
});

adminTips.post("/", async (c) => {
  const body = await parseBody(c, tipSchema);
  const tip = await new CreateTip(
    new D1TipRepository(c.get("db")),
  ).execute(body);
  c.header("Location", `/api/admin/tips/${tip.id}`);
  return c.json({ tip }, 201);
});

adminTips.put("/:id", async (c) => {
  const id = parseParam(c, "id", z.uuid());
  const body = await parseBody(c, tipUpdateSchema);
  const tip = await new UpdateTip(
    new D1TipRepository(c.get("db")),
  ).execute(id, body);
  if (!tip) throw new NotFoundError("Tip no encontrado");
  return c.json({ tip });
});

adminTips.delete("/:id", async (c) => {
  const id = parseParam(c, "id", z.uuid());
  const result = await new DeleteTip(
    new D1TipRepository(c.get("db")),
  ).execute(id);

  if (result === "not-found") throw new NotFoundError("Tip no encontrado");
  if (result === "has-orders") {
    throw new ConflictError(
      "No se puede eliminar un tip con pedidos; cambia su estado a inactivo",
    );
  }

  return c.body(null, 204);
});

export default adminTips;
