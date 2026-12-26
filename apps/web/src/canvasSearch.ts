import type { CanvasNode } from "./types";
import { presentationOf } from "./canvasPresentation";
import { canvasSourceImages } from "./canvasSourceImages";
import { imageTextKey, validImageText } from "./canvasImageText";

export function canvasSearchIndex(nodes: CanvasNode[]) {
  return nodes.map(node => {
    const fields = [node.title, node.subtitle, node.content].filter((value): value is string => Boolean(value));
    for (const media of node.media || []) {
      if (media.canvasPresentation || media.canvasObject || media.canvasAnnotations) continue;
      if (media.fileName) fields.push(media.fileName);
      if (media.url && media.title) fields.push(media.title);
    }
    const imageTexts = presentationOf(node)?.imageTexts;
    if (imageTexts && Object.keys(imageTexts).length) {
      // Removed/replaced images can leave cached OCR behind; only search current images.
      try {
        for (const image of canvasSourceImages(node.id, [node])) {
          const value = imageTexts[imageTextKey(image.url)];
          if (validImageText(value)) fields.push(value.text);
        }
      } catch { /* An unresolved image reference cannot authorize cached text. */ }
    }
    return { node, fields, text: fields.join("\n").toLocaleLowerCase() };
  });
}

export function searchCanvasIndex(index: ReturnType<typeof canvasSearchIndex>, query: string) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return index.filter(item => terms.every(term => item.text.includes(term))).slice(0, 100).map(({ node, fields }) => {
    const source = fields.find(value => terms.every(term => value.toLocaleLowerCase().includes(term)))
      || fields.find(value => terms.some(term => value.toLocaleLowerCase().includes(term))) || "";
    const position = Math.min(...terms.map(term => source.toLocaleLowerCase().indexOf(term)).filter(value => value >= 0));
    const start = Math.max(0, (Number.isFinite(position) ? position : 0) - 24);
    return { node, preview: (start ? "…" : "") + source.slice(start, start + 100) + (start + 100 < source.length ? "…" : "") };
  });
}
