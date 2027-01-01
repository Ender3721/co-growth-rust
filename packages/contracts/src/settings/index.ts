import { promptOverridesSchema } from "./prompts.js";
export * from "./prompts.js";
import { z } from "zod";

export const defaultCollaborationSchedule={idle_minutes:10,min_questions:6} as const;
export const collaborationScheduleSchema=z.object({
  idle_minutes:z.number().int().min(1).max(1440),
  min_questions:z.number().int().min(1).max(30)
});
export type CollaborationSchedule=z.infer<typeof collaborationScheduleSchema>;
export const viewKeyStateSchema=z.object({configured:z.boolean()}).strict();
export const viewKeyChangeSchema=z.object({
  current:z.string().min(1).max(128).optional(),
  next:z.string().min(8).max(128).regex(/[a-zA-Z]/).regex(/[0-9]/)
}).strict();
export type ViewKeyState=z.infer<typeof viewKeyStateSchema>;
export type ViewKeyChange=z.infer<typeof viewKeyChangeSchema>;
export const avatarSchema=z.string().max(131104).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/).nullable();
export const avatarChangeSchema=z.object({avatar:avatarSchema}).strict();
export type AvatarChange=z.infer<typeof avatarChangeSchema>;
export const SETTINGS_CONTRACT_VERSION = 1 as const;
export const contextModeSchema = z.enum(["off", "manual", "smart"]);
export type ContextMode = z.infer<typeof contextModeSchema>;

// Preserve the existing PUT behavior: enforce the original length before trim;
// omission means keep the saved prompt, while an explicit empty string clears it.
export const settingsRequestSchema = z.object({
  qa_web_search_mode: z.enum(["off","auto","always"]).optional(),
  qa_library_search: z.boolean().optional(),
  collaboration_memory: z.boolean().optional(),
  collaboration_schedule: collaborationScheduleSchema.optional(),
  preferred_model: z.string().min(1).max(120),
  context_mode: contextModeSchema,
  explain_prompt_overrides: promptOverridesSchema.optional(),
  explain_custom_prompt: z.string().max(4000).transform(value => value.trim()).optional()
});
export type SettingsRequest = z.infer<typeof settingsRequestSchema>;

// GET includes generated prompt examples/templates. They remain optional for
// clients consuming older API responses; they are never written by PUT.
export const settingsResponseSchema = z.object({
  avatar: avatarSchema.optional(),
  qa_web_search_mode: z.enum(["off","auto","always"]).optional(),
  qa_library_search: z.boolean().optional(),
  collaboration_memory: z.boolean().optional(),
  collaboration_schedule: collaborationScheduleSchema.optional(),
  preferred_model: z.string(),
  context_mode: contextModeSchema,
  explain_prompt_overrides: promptOverridesSchema.optional(),
  explain_custom_prompt: z.string().optional(),
  explain_default_template: z.string().optional(),
  explain_prompt_example: z.string().optional()
});
export type SettingsResponse = z.infer<typeof settingsResponseSchema>;
export type UserSettings = SettingsResponse;

// PUT responds with the parsed submitted preferences, not an {ok} envelope.
export const settingsSaveResponseSchema = settingsRequestSchema;
export type SettingsSaveResponse = z.infer<typeof settingsSaveResponseSchema>;

// A partial edit carries the values displayed when the user started editing.
// Omitting a field leaves it alone, including edits from another device.
export const preferenceFieldsSchema=settingsRequestSchema.partial().strict();
export type PreferenceFields=z.infer<typeof preferenceFieldsSchema>;
export const settingsPatchSchema=z.object({
  before:preferenceFieldsSchema,after:preferenceFieldsSchema
}).strict().refine(({before,after})=>Object.keys(before).length>0&&
  Object.keys(before).sort().join(",")===Object.keys(after).sort().join(","),
  {message:"Provide matching fields before and after an edit"});
export type SettingsPatch=z.infer<typeof settingsPatchSchema>;
export function preferenceEdit(before:PreferenceFields,after:PreferenceFields):SettingsPatch|null{
  const keys=(Object.keys(after)as (keyof PreferenceFields)[]).filter(key=>
    after[key]!==undefined&&JSON.stringify(before[key])!==JSON.stringify(after[key]));
  const select=(input:PreferenceFields)=>Object.fromEntries(keys.map(k=>[k,input[k]]));
  return keys.length?settingsPatchSchema.parse({before:select(before),after:select(after)}):null;
}

// Only declarative, known panel types. No scripts or request destinations
// may be supplied by a downloaded account module.
export const accountModuleSchema=z.object({
  version:z.literal(1),role:z.enum(["developer","management"]),
  panels:z.array(z.object({
    kind:z.enum(["metrics","queue","feedback","staff","credentials"]),title:z.string().max(80),
    columns:z.array(z.object({key:z.string().regex(/^[a-z_]+$/),label:z.string().max(80)})).max(24).optional(),
    periods:z.array(z.number().int().min(7).max(90)).optional(),writable:z.boolean()
  }).strict()).min(1).max(8)
}).strict();
export type AccountModule=z.infer<typeof accountModuleSchema>;
