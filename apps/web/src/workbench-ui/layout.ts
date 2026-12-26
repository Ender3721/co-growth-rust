import type { Typography } from "../features/presentation";

export const sections = ["home", "content", "study", "traces", "tools", "recycle"] as const;
export type Section = typeof sections[number];
export type Layout = Typography & { order: Section[] };
export const defaultLayout: Layout = { order: [...sections], font: "system", size: "normal" };
