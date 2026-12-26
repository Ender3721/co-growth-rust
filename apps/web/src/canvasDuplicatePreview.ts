import type { CanvasNode } from "./types";

// An inert visual snapshot keeps the source in place while React Flow drags the
// live preview. It never creates graph nodes, editors, save events or history.
export function keepDuplicateOrigins(surface: HTMLElement | null, nodes: CanvasNode[]): () => void {
  const viewport = surface?.querySelector(".react-flow__viewport");
  if (!viewport) return () => {};
  const layer = document.createElement("div");
  layer.className = "canvas-duplicate-origins";
  layer.setAttribute("aria-hidden", "true");
  layer.inert = true;
  for (const node of nodes) {
    const source = surface?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(node.id)}"]`);
    if (!source) continue;
    const clone = source.cloneNode(true) as HTMLElement;
    clone.classList.remove("react-flow__node", "selected", "dragging");
    clone.classList.add("canvas-duplicate-origin");
    clone.style.transform = `translate(${node.x}px, ${node.y}px)`;
    const originals = [source, ...source.querySelectorAll<HTMLElement>("*")];
    const copies = [clone, ...clone.querySelectorAll<HTMLElement>("*")];
    const prefix = `copy-origin-${crypto.randomUUID()}`;
    const ids = new Map(originals.filter(item => item.id).map((item, index) => [item.id, `${prefix}-${index}`]));
    copies.forEach((copy, index) => {
      for (const attribute of [...copy.attributes]) {
        if (attribute.name === "data-id" || attribute.name.startsWith("on")) copy.removeAttribute(attribute.name);
        else if (attribute.name === "id") copy.id = ids.get(attribute.value)!;
        else if (attribute.value.includes("url(#")) copy.setAttribute(attribute.name, attribute.value.replace(/url\(#([^)]*)\)/g, (value, id: string) => ids.has(id) ? `url(#${ids.get(id)})` : value));
        else if (["href", "xlink:href"].includes(attribute.name) && attribute.value.startsWith("#") && ids.has(attribute.value.slice(1))) copy.setAttribute(attribute.name, `#${ids.get(attribute.value.slice(1))}`);
      }
      copy.removeAttribute("autofocus"); copy.removeAttribute("tabindex");
      const original = originals[index];
      if (copy instanceof HTMLTextAreaElement && original instanceof HTMLTextAreaElement) copy.value = original.value;
      if (copy instanceof HTMLInputElement && original instanceof HTMLInputElement) copy.value = original.value;
      if (copy instanceof HTMLCanvasElement && original instanceof HTMLCanvasElement && original.width && original.height) copy.getContext("2d")?.drawImage(original, 0, 0);
    });
    layer.append(clone);
    viewport.append(layer);
    copies.forEach((copy, index) => { copy.scrollTop = originals[index].scrollTop; copy.scrollLeft = originals[index].scrollLeft; });
  }
  return () => layer.remove();
}
