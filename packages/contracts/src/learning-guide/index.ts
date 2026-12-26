import { z } from "zod";

export const guideFocusSchema = z.enum(["balanced", "practice", "theory"]);
export type GuideFocus = z.infer<typeof guideFocusSchema>;
export const guidePreferencesSchema = z.object({
  version: z.number().int().nonnegative(),
  focus: guideFocusSchema
}).strict();
export type GuidePreferencesInput = z.infer<typeof guidePreferencesSchema>;
