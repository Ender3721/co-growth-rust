import { z } from "zod";

export const cardMediaSchema = z.object({
  id: z.string().min(1), kind: z.enum(["link", "image", "pdf", "audio", "video", "text", "file"]),
  title: z.string(), url: z.string().refine((value) => /^(https?:\/\/|data:)/i.test(value)),
  slot: z.enum(["left", "right", "bottom"]), storageMode: z.enum(["url", "data-url"]).optional(),
  fileName: z.string().optional(), mimeType: z.string().optional(), aiInput: z.boolean().optional(),
  size: z.number().nonnegative().optional(), createdAt: z.string().optional(),
  sketchPosition: z.object({ x: z.number().finite().min(-10000).max(10000), y: z.number().finite().min(-10000).max(10000) }).optional(),
  sketch: z.object({
    version: z.literal(1), width: z.literal(800), height: z.literal(500),
    strokes: z.array(z.object({ color: z.string().regex(/^#[0-9a-f]{6}$/i), width: z.number().min(1).max(50),
      points: z.array(z.tuple([z.number().finite().min(0).max(800), z.number().finite().min(0).max(500)])).min(1).max(2000)
    })).max(500)
  }).optional()
}).refine(value => !value.sketch || (value.kind === "image" && value.url.startsWith("data:image/png;base64,")), "invalid_sketch")
  .refine(value => !value.sketch || JSON.stringify(value).length <= 4 * 1024 * 1024, "sketch_too_large");

export type CardMedia = z.infer<typeof cardMediaSchema>;
