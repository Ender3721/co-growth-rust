export type GemWork = "cognitive" | "social_altruistic" | "instrumental" | "prestige";
export type GemMode = "split" | "complementary" | "analogous";
export type GemScale = "personality" | "learning" | "work_orientation";
export type GemAppearance = {
  work: GemWork; mode: GemMode;
  shape: "diamond" | "hexagon" | "octagon";
  proportion: "slender" | "balanced" | "broad";
  facets: "offset" | "balanced" | "aligned";
  corners: "sharp" | "soft" | "rounded";
  reflection: "split" | "continuous";
};
export type GemSnapshot = {
  ready: boolean; appearance: GemAppearance | null;
  activity: { level: 1 | 2 | 3; count?: number; window_days?: number; window_start?: string; window_end?: string };
};
export type PersonalGem = GemSnapshot & {
  version: number; missing: GemScale[]; basis_updated_at: string | null;
  user?: { id: string; display_name: string };
};
export type CardGem = { card_id: string; node_id?: string; role?: "source" | "editor"; contributor: { id: string; display_name: string }; gem: GemSnapshot; collected?: boolean; is_self?: boolean };
export type CollectedGem = { contributor: { id: string; display_name: string }; gem: GemSnapshot; collected_at: string };
export function gemPersonality(appearance: GemAppearance) {
  return {
    o: ({ diamond: 20, hexagon: 50, octagon: 80 })[appearance.shape],
    c: ({ offset: 20, balanced: 50, aligned: 80 })[appearance.facets],
    e: ({ slender: 20, balanced: 50, broad: 80 })[appearance.proportion],
    a: ({ sharp: 20, soft: 50, rounded: 80 })[appearance.corners],
    s: appearance.reflection === "split" ? 25 : 75
  };
}

export type CanvasGemRow = { node_id: string; gems: CardGem[] };
