import type { GemWork, GemMode } from "./personalGemTypes";
export function palette(work: GemWork, mode: GemMode): { main: string; secondary: string; reflection: string; shadow: string; relation: string };
export function render(config: { work: GemWork; mode: GemMode; personality: { o: number; c: number; e: number; a: number; s: number }; level: 1 | 2 | 3 }, size?: number, id?: string): string;
