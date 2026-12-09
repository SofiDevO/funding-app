import { z } from "zod";
import {
  MAX_TIP_ORDER_QUANTITY,
  MAX_TIP_PRICE_MXN,
  MIN_TIP_PRICE_MXN,
} from "@/consts";

const imageUrlSchema = z.union([
  z.url(),
  z
    .string()
    .regex(/^\/api\/media\/images\/tips\/[0-9a-f-]{36}\.(?:png|jpe?g|webp|avif)$/i),
]);

export const tipSchema = z.object({
  title: z.string().trim().min(3).max(80),
  productName: z.string().trim().min(3).max(80),
  productImage: imageUrlSchema,
  category: z.string().trim().max(50).optional(),
  price: z
    .number()
    .min(MIN_TIP_PRICE_MXN)
    .max(MAX_TIP_PRICE_MXN)
    .refine(
      (price) => Math.abs(price * 100 - Math.round(price * 100)) < 1e-8,
      { error: "El precio debe tener máximo dos decimales" },
    ),
  status: z.enum(["active", "inactive"]).optional(),
  sortOrder: z.number().int().min(0).optional(),
});

export const tipUpdateSchema = tipSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { error: "Envia al menos un campo para actualizar" },
);

export const tipCheckoutSchema = z.object({
  tipId: z.uuid(),
  quantity: z.number().int().min(1).max(MAX_TIP_ORDER_QUANTITY),
});
