import { Hono } from "hono";
import { z } from "zod";

import type { AppEnv } from "@/types/env";
import { D1GoalRepository } from "@/infrastructure/database/goal.repository";
import { D1DonationRepository } from "@/infrastructure/database/donation.repository";
import { ConflictError, NotFoundError } from "../errors/http-error";
import { parseBody, parseParam } from "../middleware/validate";
import { requireAdmin } from "../middleware/auth";
import {
  deleteUnreferencedImages,
  goalImageUrls,
} from "../lib/r2-cleanup";

import { GetGoals } from "@/application/use-cases/goals/get";
import { GetGoalById } from "@/application/use-cases/goals/get-by-id";
import { goalSchema, goalUpdateSchema } from "../schemas/goal-schema";
import { CreateGoal } from "@/application/use-cases/goals/create";
import { updateGoal } from "@/application/use-cases/goals/update";
import { DeleteGoal } from "@/application/use-cases/goals/delete";
import { GetGoalProgress } from "@/application/use-cases/goals/get-progress";

const goals = new Hono<AppEnv>();

// POST

goals.post("/", requireAdmin, async (c) => {
  const body = await parseBody(c, goalSchema);

  const goal = await new CreateGoal(new D1GoalRepository(c.get("db"))).execute(
    body,
  );

  c.header("Location", `/api/goals/${goal.id}`);
  return c.json({ goal }, 201);
});

// PUT

goals.put("/:id", requireAdmin, async (c) => {
  const id = parseParam(c, "id", z.uuid());
  const body = await parseBody(c, goalUpdateSchema);
  const repository = new D1GoalRepository(c.get("db"));

  // Read before writing: these are the URLs that may become unreferenced.
  const previous = await repository.findById(id);
  if (!previous) throw new NotFoundError("Goal not found");

  const goal = await new updateGoal(repository).execute(id, body);
  if (!goal) throw new NotFoundError("Goal not found");

  const keptUrls = new Set([goal.imageUrl, ...goal.gallery]);
  const removedUrls = [previous.imageUrl, ...previous.gallery].filter(
    (url) => !keptUrls.has(url),
  );

  // D1 already committed; a failed R2 cleanup must not fail the request.
  await deleteUnreferencedImages(c.get("r2"), removedUrls);

  return c.json({ goal });
});

// DELETE

goals.delete("/:id", requireAdmin, async (c) => {
  const id = parseParam(c, "id", z.uuid());
  const repository = new D1GoalRepository(c.get("db"));
  const previous = await repository.findById(id);

  const result = await new DeleteGoal(
    repository,
    new D1DonationRepository(c.get("db")),
  ).execute(id);

  if (result === "not-found") throw new NotFoundError("Meta no encontrada");
  if (result === "has-donations")
    throw new ConflictError("No se puede eliminar una meta con donaciones");

  // The row is gone; clean its images afterwards.
  if (previous) {
    await deleteUnreferencedImages(c.get("r2"), goalImageUrls(previous));
  }

  return c.body(null, 204);
});

// GET /api/goals

goals.get("/", async (c) => {
  const useCase = new GetGoals(new D1GoalRepository(c.get("db")));
  const list = await useCase.execute();
  c.header("Cache-Control", "public, max-age=30");
  return c.json({ goals: list });
});

// GET GOALS Progress
goals.get("/:id/progress", async (c) => {
  const id = parseParam(c, "id", z.uuid());
  const progress = await new GetGoalProgress(
    new D1GoalRepository(c.get("db")),
  ).execute(id);

  if (!progress) throw new NotFoundError("Goal not found");
  c.header("Cache-Control", "no-store");
  return c.json({ progress });
});

// GET /api/goals/:id

goals.get("/:id", async (c) => {
  const id = parseParam(c, "id", z.uuid());
  const useCase = new GetGoalById(new D1GoalRepository(c.get("db")));
  const goal = await useCase.execute(id);

  if (
    !goal ||
    (goal.status !== "active" && goal.status !== "completed")
  ) {
    throw new NotFoundError("Goal not found");
  }
  c.header("Cache-Control", "public, max-age=30");
  return c.json({ goal });
});

export default goals;
