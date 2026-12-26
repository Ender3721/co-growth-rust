import { t } from "./i18n";
import type { GemAppearance } from "./personalGemTypes";

// These facets already encode the five personality dimensions. Activity changes
// the artwork, but does not change this portrait of the person.
export function personalGemPortrait(appearance: GemAppearance) {
  const openness = {
    diamond: "你偏爱熟悉而踏实的生活",
    hexagon: "你珍惜熟悉的事物，也愿意尝试新鲜",
    octagon: "你对新事物充满好奇"
  };
  const energy = {
    slender: "也享受独处的自在",
    balanced: "在相处与独处之间都能找到自在",
    broad: "也乐于与人交流和分享"
  };
  const rhythm = {
    offset: "做事灵活",
    balanced: "做事有计划，也留有余地",
    aligned: "做事细致"
  };
  const warmth = {
    sharp: "待人坦诚，也有自己的坚持",
    soft: "体谅他人，也有自己的主见",
    rounded: "待人温和"
  };
  const feeling = {
    split: "感受细腻，容易被生活中的小事打动",
    continuous: "面对变化时，心里也有自己的节奏"
  };
  return t("{0}，{1}。{2}，{3}；{4}。",
    t(openness[appearance.shape]), t(energy[appearance.proportion]),
    t(rhythm[appearance.facets]), t(warmth[appearance.corners]), t(feeling[appearance.reflection]));
}
