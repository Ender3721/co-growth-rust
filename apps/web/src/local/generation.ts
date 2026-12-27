import type { Piece, Proposal, Relation } from "./draft";
import type { Runtime } from "./runtime";

export type GeneratorMethods = {
  split: Map<string, { hint: string; run: (text: string) => Piece[] }>;
  organize: Map<string, (items: Piece[]) => Relation[]>;
};

// Use exactly the implementations in the resolved wiring. A missing method
// must never silently run a different parser or change the user's structure.
export function generationPlan(runtime: Runtime, methods: GeneratorMethods) {
  const { bound } = runtime.report;
  const single = (key: string) => bound[key]?.length === 1 ? bound[key][0] : "";
  const split = single("split"), organize = single("organize");
  const parser = methods.split.get(split), connect = methods.organize.get(organize);
  const first = runtime.catalog.modules[split], second = runtime.catalog.modules[organize];
  if (!parser || !connect || !first || !second || single("textSource") !== "source.manual") return;
  const organizeItems = (items: Piece[]) => {
    const links = connect(items);
    const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < items.length;
    if (links.some(e => !valid(e.from) || !valid(e.to) || e.from === e.to)) {
      throw Error("连线端点无效，请检查关系组织方式。");
    }
    return links;
  };
  return {
    key: JSON.stringify([split, organize]),
    title: first.name + " · " + second.name,
    parser: first.name, organizer: second.name,
    hint: parser.hint,
    file: single("document") === "source.file",
    organize: organizeItems,
    preview(text: string): Proposal {
      const items = parser.run(text);
      if (!items.length || items.length > 200 || items.some(n => n.content.length > 20000)) {
        throw Error("每次可预览 1 至 200 张卡片，单张正文最多 2 万字。");
      }
      const links = organizeItems(items);
      return { items, links };
    }
  };
}
