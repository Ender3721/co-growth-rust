export type CanvasDisplayCategory = "general" | "content_summary";

export function canvasCategory(canvas: { display_category?: CanvasDisplayCategory; canvas_type?: string }): CanvasDisplayCategory {
  return canvas.display_category ?? (canvas.canvas_type === "content_summary" ? "content_summary" : "general");
}

/** Old cached engineering canvases join the same list as general canvases. */
export function matchesCanvasCategory(canvas: { display_category?: CanvasDisplayCategory; canvas_type?: string }, type: string) {
  return canvasCategory(canvas) === (type === "content_summary" ? "content_summary" : "general");
}

export function canonicalLibraryView<T extends string>(view: T): T | "canvas" | "cards-knowledge" {
  return view === "engineering" ? "canvas" : view === "cards-engineering" ? "cards-knowledge" : view;
}
