import { z } from "zod";

/**
 * Absolute URL, or the relative path served by the local media route. Local
 * uploads use `/api/media/images/...` so they work on any dev port.
 */
const imageUrlSchema = z.union([
  z.url(),
  z
    .string()
    .regex(
      /^\/api\/media\/images\/(?:goals|tips)\/[0-9a-f-]{36}\.(?:png|jpe?g|webp|avif)$/i,
    ),
]);

const rewardListSchema = z.array(z.string().trim().min(1).max(255)).max(20);

export const goalSchema = z.object({
  title: z.string().trim().min(3).max(255),
  excerpt: z.string().trim().min(10).max(160),
  description: z.string().trim().min(10).max(2000),
  imageUrl: imageUrlSchema,
  productUrl: z.url().optional(),
  targetAmount: z.number().positive().max(1_000_000),
  rewards: z
    .object({
      standard: rewardListSchema.default([]),
      friend: rewardListSchema.default([]),
      supporter: rewardListSchema.default([]),
      patron: rewardListSchema.default([]),
      legend: rewardListSchema.default([]),
    })
    .optional(),
  gallery: z.array(imageUrlSchema).max(10).optional(),
  status: z.enum(["active", "draft", "completed", "paused"]).optional(),
});

export const goalUpdateSchema = goalSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { error: "Envia al menos un campo para actualizar" },
);
