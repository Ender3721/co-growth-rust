// Measure the controls independently of the body. Saved height always describes
// the expanded card; switching views only changes its displayed height.
export type CanvasCardLayout = { normal: number; compact: number; body: number; compactOffset?: number };
// One line, its padding and borders. The initial height is independent of this resize limit.
export const MIN_CANVAS_CARD_BODY_HEIGHT = 44;
export const STRUCTURE_CARD_WIDTH = 340;

export function canvasCardWidth(node: { type: string; collapsed?: boolean; width?: number }) {
  const width = node.width || 330;
  return node.collapsed && (node.type === "file" || node.type === "folder") ? Math.max(STRUCTURE_CARD_WIDTH, width) : width;
}

export function resizeCanvasCardLayout(layout: CanvasCardLayout, height: number, compact: boolean): CanvasCardLayout {
  const normalChrome = layout.normal - layout.body;
  const compactChrome = layout.compact - layout.body;
  const body = Math.max(MIN_CANVAS_CARD_BODY_HEIGHT, Math.round(height - (compact ? compactChrome : normalChrome)));
  return { ...layout, normal: normalChrome + body, compact: compactChrome + body, body };
}

function controlsProbe(card: HTMLElement) {
  const width = card.offsetWidth;
  const content = card.querySelector('.node-main-content');
  if (!width || !content) return null;
  // The body is measured at zero height. Copy its box, leaving the live
  // Markdown, images and selectable OCR characters out of the layout probe.
  function cloneControls(node: Node): Node {
    if (node === content) return node.cloneNode(false);
    if (!node.contains(content)) return node.cloneNode(true);
    const shell = node.cloneNode(false);
    node.childNodes.forEach(child => shell.appendChild(cloneControls(child)));
    return shell;
  }
  const clone = cloneControls(card) as HTMLElement;
  clone.classList.remove('reading-compact');
  clone.removeAttribute('data-canvas-selection-card');
  clone.setAttribute('aria-hidden', 'true');
  clone.inert = true;
  Object.assign(clone.style, { position: 'fixed', left: '-100000px', top: '0', width: `${width}px`, height: 'auto', visibility: 'hidden', pointerEvents: 'none' });
  clone.style.setProperty('--canvas-body-height', '0px');
  // Measuring controls does not need embedded documents or media to load again.
  clone.querySelectorAll('iframe, video, audio').forEach(element => element.removeAttribute('src'));
  const outer = getComputedStyle(card.parentElement!);
  const body = clone.querySelector<HTMLElement>('.node-main-content')!;
  return {
    clone, border: parseFloat(outer.borderTopWidth) + parseFloat(outer.borderBottomWidth),
    bodyTop: () => body.getBoundingClientRect().top - clone.getBoundingClientRect().top
  };
}

type Measurement = { card: HTMLElement; savedHeight?: number; report: (layout: CanvasCardLayout) => void };

function measureCards(requests: Measurement[]) {
  const fragment = document.createDocumentFragment();
  const probes = requests.flatMap(request => {
    const probe = request.card.isConnected && controlsProbe(request.card);
    if (!probe) return [];
    fragment.appendChild(probe.clone);
    return [{ ...probe, request, normal: 0, top: 0 }];
  });
  if (!probes.length) return;
  document.body.appendChild(fragment);
  try {
    for (const p of probes) { p.normal = p.clone.offsetHeight + p.border; p.top = p.bodyTop(); }
    for (const p of probes) p.clone.classList.add('reading-compact');
    const layouts = probes.map(p => {
      const body = Math.max(MIN_CANVAS_CARD_BODY_HEIGHT, Math.round((p.request.savedHeight || p.normal + 140) - p.normal));
      return { normal: p.normal + body, compact: p.clone.offsetHeight + p.border + body, body, compactOffset: p.top - p.bodyTop() };
    });
    probes.forEach((p, i) => p.request.report(layouts[i]));
  } finally {
    for (const p of probes) p.clone.remove();
  }
}

const pending = new Map<HTMLElement, Measurement>();
let frame = 0;
export function scheduleCanvasCardLayout(request: Measurement) {
  pending.set(request.card, request);
  if (!frame) frame = requestAnimationFrame(() => {
    frame = 0;
    const batch = [...pending.values()];
    pending.clear();
    measureCards(batch);
  });
  return () => {
    if (pending.get(request.card) === request) pending.delete(request.card);
    if (!pending.size && frame) { cancelAnimationFrame(frame); frame = 0; }
  };
}

export function measureCanvasCardLayout(card: HTMLElement, savedHeight?: number): CanvasCardLayout | null {
  let result: CanvasCardLayout | null = null;
  measureCards([{ card, savedHeight, report: layout => { result = layout; } }]);
  return result;
}
