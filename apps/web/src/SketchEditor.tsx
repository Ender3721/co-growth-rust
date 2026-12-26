import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { drawSketch, emptySketch, type SketchData, type SketchStroke } from "./sketch";
import type { CanvasMedia } from "./types";
import { MarkdownContent } from "./MarkdownContent";
import "./sketch.css";

export type SketchReference = { title: string; content?: string; note?: string };
type CardSide = "left" | "top" | "right" | "bottom";
const cardSides: { value: CardSide; label: string; arrow: string }[] = [
  { value: "left", label: "左侧", arrow: "←" }, { value: "top", label: "上方", arrow: "↑" },
  { value: "right", label: "右侧", arrow: "→" }, { value: "bottom", label: "下方", arrow: "↓" }
];

export function SketchEditor({ item, reference, onSave, onClose }: { item?: CanvasMedia; reference: SketchReference; onSave: (item: CanvasMedia) => void; onClose: () => void }) {
  const [sketch, setSketch] = useState<SketchData>(() => item?.sketch || emptySketch());
  const [redo, setRedo] = useState<SketchStroke[]>([]);
  const [title, setTitle] = useState(item?.title || "我的草图");
  const [color, setColor] = useState("#243c3a");
  const [width, setWidth] = useState(3);
  const [eraser, setEraser] = useState(false);
  const [error, setError] = useState("");
  const [cardSide, setCardSide] = useState<CardSide>("left");
  const stage = useRef<HTMLDivElement>(null);
  const [sheetSize, setSheetSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = stage.current;
    if (!element) return;
    const resize = () => {
      const scale = Math.max(0, Math.min(element.clientWidth / 800, element.clientHeight / 500));
      setSheetSize({ width: 800 * scale, height: 500 * scale });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element); resize();
    return () => observer.disconnect();
  }, []);
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const active = useRef<{ pointerId: number; stroke: SketchStroke } | null>(null);
  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => { dialog.current?.close(); trigger?.focus?.({ preventScroll: true }); };
  }, []);
  useEffect(() => { const context = canvas.current?.getContext("2d"); if (context) drawSketch(context, sketch); }, [sketch]);
  function point(event: PointerEvent<HTMLCanvasElement>): [number, number] {
    const box = event.currentTarget.getBoundingClientRect();
    return [Math.round(Math.max(0, Math.min(sketch.width, (event.clientX - box.left) * sketch.width / box.width))), Math.round(Math.max(0, Math.min(sketch.height, (event.clientY - box.top) * sketch.height / box.height)))];
  }
  function start(event: PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0 || active.current) return;
    if (sketch.strokes.length >= 500) { setError("草图最多保留 500 笔，请撤销部分笔画后继续。"); return; }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    active.current = { pointerId: event.pointerId, stroke: { color: eraser ? "#ffffff" : color, width: eraser ? width * 5 : width, points: [point(event)] } };
    setRedo([]); setError("");
    paint();
  }
  function paint() {
    const context = canvas.current?.getContext("2d");
    if (context) drawSketch(context, { ...sketch, strokes: [...sketch.strokes, ...(active.current ? [active.current.stroke] : [])] });
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    const current = active.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const next = point(event), previous = current.stroke.points[current.stroke.points.length - 1];
    if (current.stroke.points.length < 2000 && (next[0] !== previous[0] || next[1] !== previous[1])) current.stroke.points.push(next);
    paint();
  }
  function finish(event: PointerEvent<HTMLCanvasElement>, cancelled = false) {
    const current = active.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (!cancelled) move(event);
    active.current = null;
    if (!cancelled) setSketch(value => ({ ...value, strokes: [...value.strokes, current.stroke] }));
    else paint();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function save() {
    if (!canvas.current || active.current) return;
    const url = canvas.current.toDataURL("image/png");
    if (url.length + JSON.stringify(sketch).length > 4 * 1024 * 1024) { setError("草图超过 4 MB，请减少笔画后保存。"); return; }
    const cleanTitle = title.trim() || "我的草图";
    onSave({ ...item, id: item?.id || crypto.randomUUID(), kind: "image", title: cleanTitle, url, slot: item?.slot || "right", storageMode: "data-url", mimeType: "image/png", fileName: `${cleanTitle}.png`, size: Math.floor((url.length - url.indexOf(",") - 1) * .75), createdAt: item?.createdAt || new Date().toISOString(), sketch });
  }
  return createPortal(<dialog ref={dialog} className="sketch-dialog nodrag nopan nowheel" aria-label="草图编辑器" onCancel={event => { event.preventDefault(); onClose(); }} onPointerDown={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    <div className="sketch-heading"><div><small>卡片草图</small><h2>{item ? "编辑草图" : "创建草图"}</h2></div><button type="button" onClick={onClose} aria-label="关闭草图编辑器">关闭</button></div>
    <div className="sketch-layout-bar">
      <div className="sketch-side-switch" role="group" aria-label="卡片位置">
        <span>卡片位置</span>{cardSides.map(side => <button type="button" key={side.value} aria-label={`卡片在${side.label}`} aria-pressed={cardSide === side.value} onClick={() => setCardSide(side.value)}><span aria-hidden="true">{side.arrow}</span>{side.label}</button>)}
      </div>
      <span className="sketch-layout-hint">卡片在一侧，另一侧画草图</span>
    </div>
    <div className="sketch-workspace" data-card-side={cardSide}>
      <article className="sketch-reference" aria-label="参考卡片" tabIndex={0}>
        <div className="sketch-reference-label">参考卡片</div>
        <h3>{reference.title.trim() || "未命名卡片"}</h3>
        {reference.content?.trim() ? <MarkdownContent content={reference.content} /> : <p className="sketch-reference-empty">这张卡片暂时没有正文，可以先画下你的想法。</p>}
        {reference.note?.trim() && <section className="sketch-reference-note"><h4>实践理解</h4><MarkdownContent content={reference.note} /></section>}
      </article>
      <section className="sketch-drawing" aria-label="草图绘制面板">
    <label className="sketch-title">名称<input value={title} maxLength={120} onChange={event => setTitle(event.target.value)} autoFocus /></label>
    <div className="sketch-tools">
      <button type="button" aria-pressed={!eraser} onClick={() => setEraser(false)}>画笔</button>
      <button type="button" aria-pressed={eraser} onClick={() => setEraser(true)}>橡皮</button>
      <label>颜色<input type="color" aria-label="画笔颜色" value={color} onChange={event => { setColor(event.target.value); setEraser(false); }} /></label>
      <label>粗细<select aria-label="画笔粗细" value={width} onChange={event => setWidth(Number(event.target.value))}>{[2, 3, 6, 10].map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      <button type="button" disabled={!sketch.strokes.length} onClick={() => { setRedo(value => [...value, sketch.strokes[sketch.strokes.length - 1]]); setSketch(value => ({ ...value, strokes: value.strokes.slice(0, -1) })); }}>撤销</button>
      <button type="button" disabled={!redo.length} onClick={() => { setSketch(value => ({ ...value, strokes: [...value.strokes, redo[redo.length - 1]] })); setRedo(value => value.slice(0, -1)); }}>重做</button>
    </div>
    <div className="sketch-sheet" ref={stage}><canvas style={sheetSize.width ? sheetSize : { visibility: "hidden" }} ref={canvas} width={sketch.width} height={sketch.height} aria-label="草图绘图区" onPointerDown={start} onPointerMove={move} onPointerUp={event => finish(event)} onPointerCancel={event => finish(event, true)} onLostPointerCapture={event => finish(event, true)} /></div>
    <p className="sketch-hint">用鼠标、触控笔或手指绘制。保存后附在卡片上，可在画布中拖动定位点摆放。</p>
      </section>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="sketch-footer"><button type="button" onClick={onClose}>取消</button><button type="button" className="sketch-save" onClick={save} disabled={!sketch.strokes.length}>保存草图</button></div>
  </dialog>, document.body);
}

export function SketchAttachments({ media, reference, onChange, disabled = false }: { media: CanvasMedia[]; reference: SketchReference; onChange: (media: CanvasMedia[]) => void; disabled?: boolean }) {
  const [editing, setEditing] = useState<CanvasMedia | "new" | null>(null);
  return <div className="sketch-attachments">
    <button type="button" disabled={disabled} onClick={() => setEditing("new")}>＋ 创建草图</button>
    <div className="sketch-thumbnails">{media.filter(item => item.sketch).map(item => <div key={item.id}><button type="button" disabled={disabled} onClick={() => setEditing(item)}><img src={item.url} alt={item.title} /><span>{item.title} · 编辑</span></button><button type="button" disabled={disabled} onClick={() => onChange(media.filter(value => value.id !== item.id))}>删除草图</button></div>)}</div>
    {editing && <SketchEditor reference={reference} item={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} onSave={item => { onChange(editing === "new" ? [...media, item] : media.map(value => value.id === item.id ? item : value)); setEditing(null); }} />}
  </div>;
}
