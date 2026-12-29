export type OverviewFace = {
  id: string; title: string; width: number; height: number; parentNodeId?: string;
};
export type OverviewLink = { source: string; target: string; directed?: boolean };

// Sizes are in canvas coordinates. React Flow scales the entire canvas afterwards.
export const OVERVIEW_SIZES = [112, 72, 48, 32, 24] as const;

export function overviewFamilies(faces: OverviewFace[], edges: OverviewLink[]) {
  const byId = new Map(faces.map(face => [face.id, face]));
  const incoming = new Map<string, string | null>();
  // Older scenes and project previews may only carry the links. Never guess
  // between multiple parents, or turn the reverse of a known link into a parent.
  for (const { source, target, directed } of edges) {
    if (directed === false || source === target || !byId.has(source) || byId.get(source)?.parentNodeId === target) continue;
    const previous = incoming.get(target);
    incoming.set(target, previous === undefined || previous === source ? source : null);
  }
  return new Map(faces.map(face => {
    const parent = face.parentNodeId || incoming.get(face.id);
    const family = parent && parent !== face.id && byId.has(parent) ? "parent:" + parent : "single:" + face.id;
    return [face.id, family];
  }));
}

type Box = { width: number; height: number };
type Measurement = Box & { title: string; family: string; scale: number; size: number };

// The browser handles word breaks, mixed scripts and emoji. Batch all cold
// measurements in one isolated layout per step; a zoom never changes these boxes.
function measure(items: Measurement[]) {
  if (!items.length) return;
  const rack = document.createElement("div");
  rack.style.cssText = "position:fixed;inset:0;width:0;height:0;contain:strict;overflow:hidden;visibility:hidden;pointer-events:none";
  let pending = items.map(item => {
    const probe = document.createElement("span");
    probe.className = "canvas-overview-probe";
    probe.style.fontFamily = item.family;
    probe.style.width = Math.max(0, item.width * .94 - .02) + "px";
    probe.textContent = item.title;
    rack.appendChild(probe);
    return { item, probe };
  });
  document.body.appendChild(rack);
  try {
    for (let step = 0; pending.length; step++) {
      // An unusually long title may need smaller steps below the normal scale.
      const size = OVERVIEW_SIZES[step] ?? OVERVIEW_SIZES[4] * .75 ** (step - 4);
      for (const { item, probe } of pending) {
        item.size = Math.max(.5, size * item.scale);
        probe.style.fontSize = item.size + "px";
      }
      pending = pending.filter(({ item, probe }) => item.size > .5 &&
        (probe.getBoundingClientRect().height > item.height * .96 || probe.scrollWidth > probe.clientWidth));
    }
  } finally {
    rack.remove();
  }
}

// One observer per scene. Cache the last real dimensions of virtualized cards
// so that panning a small sibling out of view cannot enlarge the others.
export class OverviewTypography {
  private faces = new Map<string, OverviewFace>();
  private groups = new Map<string, string>();
  private mounted = new Map<HTMLElement, { id: string; box?: Box }>();
  private boxes = new Map<string, Box>();
  private measurements = new Map<string, Measurement>();
  private sceneWidth?: number;
  private readonly resize = (entries: ResizeObserverEntry[]) => {
    for (const { target, contentRect: { width, height } } of entries) {
      const face = this.mounted.get(target as HTMLElement);
      if (!face) continue;
      face.box = width && height ? { width, height } : undefined;
      if (face.box) this.boxes.set(face.id, face.box);
    }
    this.fit();
  };
  private observer?: ResizeObserver;
  private edges?: OverviewLink[];

  // A late web font can change line breaks without resizing the card or
  // changing the computed font-family string. Invalidate sleeping cards too.
  listenForFonts() {
    const fonts = document.fonts;
    if (!fonts) return;
    let pending: Promise<FontFaceSet> | undefined;
    // WebKit can omit loadingdone for local faces. The ready promise resolves
    // after layout has switched to the newly available glyphs.
    const watch = () => {
      const ready = fonts.ready;
      if (pending === ready) return;
      pending = ready;
      void ready.then(() => {
        if (pending !== ready || !this.measurements.size) return;
        this.measurements.clear();
        this.fit();
      });
    };
    fonts.addEventListener("loading", watch);
    if (fonts.status === "loading") watch();
    return () => {
      pending = undefined;
      fonts.removeEventListener("loading", watch);
    };
  }

  update(faces: OverviewFace[], edges: OverviewLink[], sceneWidth?: number) {
    if (this.edges === edges && this.sceneWidth === sceneWidth && this.faces.size === faces.length &&
      faces.every(face => {
        const previous = this.faces.get(face.id);
        return previous && previous.title === face.title && previous.parentNodeId === face.parentNodeId &&
          previous.width === face.width && previous.height === face.height;
      })) return;
    const next = new Map(faces.map(face => [face.id, face]));
    for (const [id, previous] of this.faces) {
      const face = next.get(id);
      if (!face || face.width !== previous.width || face.height !== previous.height) this.boxes.delete(id);
      if (!face) this.measurements.delete(id);
    }
    this.faces = next;
    this.edges = edges;
    this.groups = overviewFamilies(faces, edges);
    this.sceneWidth = sceneWidth;
    // A thumbnail is visible from the first paint. In WebKit the first resize
    // notification can arrive a frame later, leaving a clipped default title.
    if (sceneWidth) for (const [element, face] of this.mounted) {
      const { clientWidth: width, clientHeight: height } = element;
      if (!width || !height) continue;
      face.box = { width, height };
      this.boxes.set(face.id, face.box);
    }
    this.fit();
  }

  watch(element: HTMLElement, id: string) {
    this.mounted.set(element, { id });
    this.observer ??= new ResizeObserver(this.resize);
    this.observer.observe(element);
    return () => {
      this.observer?.unobserve(element);
      this.mounted.delete(element);
    };
  }

  private fit() {
    const visible = new Map<string, HTMLElement>();
    for (const [element, { id, box }] of this.mounted) if (box) visible.set(id, element);
    const first = visible.values().next().value;
    if (!first) return;
    const scene = this.sceneWidth && first.closest<HTMLElement>(".canvas-preview-scene");
    const scale = scene && this.sceneWidth ? scene.offsetWidth / this.sceneWidth : 1;
    const family = getComputedStyle(first.firstElementChild!).fontFamily;
    const active = new Set(Array.from(visible.keys(), id => this.groups.get(id)));
    const changed: Measurement[] = [];
    const members: [string, Measurement][] = [];
    for (const [id, face] of this.faces) {
      const group = this.groups.get(id)!;
      if (!active.has(group)) continue;
      const title = visible.get(id)?.title || face.title;
      const { width, height } = this.boxes.get(id) ?? face;
      let item = this.measurements.get(id);
      if (!item || item.width !== width || item.height !== height || item.title !== title ||
        item.family !== family || item.scale !== scale) {
        item = { title, width, height, family, scale, size: 0 };
        changed.push(item);
        this.measurements.set(id, item);
      }
      members.push([group, item]);
    }
    measure(changed);
    const sizes = new Map<string, number>();
    for (const [group, item] of members) sizes.set(group, Math.min(item.size, sizes.get(group) ?? Infinity));
    for (const [id, element] of visible) {
      const size = sizes.get(this.groups.get(id)!);
      if (size && element.style.getPropertyValue("--overview-font-size") !== size + "px") {
        element.style.setProperty("--overview-font-size", size + "px");
        element.dataset.overviewSized = "";
      }
    }
  }
}
