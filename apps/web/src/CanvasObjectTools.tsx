import { t } from "./i18n";
import { matchesShortcut, shortcutAria, shortcutTitle, useShortcutBindings } from "./keyboardShortcuts";
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { Handle, NodeResizer, Position, useReactFlow, type Node, type NodeProps } from "@xyflow/react";
import { Circle, Diamond, Eraser, Minus, MousePointer2, MoveUpRight, Pencil, Redo2, Square, Triangle, Type, Undo2, X, PanelsTopLeft } from "lucide-react";
import { CanvasEraserSurface } from "./CanvasEraserSurface";
import { CanvasInlineTextEditor } from "./CanvasInlineTextEditor";
import type { CanvasNode } from "./types";
import { createObject, objectOf, objectMedia, envelopeBinding, normalizedObjectStyle, applicableObjectStyleKeys, type ObjectKind, type ObjectStyle } from "./canvasObjects";
import "./canvasObjects.css";
import { CanvasDrawingSettings } from './CanvasDrawingSettings';
import { createPenDrawing } from './canvasDrawing';
import { CanvasStructurePicker, CanvasStructureContent } from './CanvasStructurePanel';
import { structureOf } from './canvasStructures';

import { ObjectPicture } from "./CanvasObjectPicture";

type ObjectData = {
  node: CanvasNode; readOnly: boolean; onUpdate: (id: string, patch: Partial<CanvasNode>) => void;
  onObjectEdit?: (id: string) => void; objectTextEditKey?: string;
  onCommitObjectText: (id: string, sessionKey: string, content: string) => void;
  onFinishObjectTextEdit: (id: string, sessionKey: string, restoreFocus?: boolean) => void;
  onEditingActivity: () => void;
  onRegisterEditorCommit: (id: string, commit: (() => void) | null) => void;
  objectGroupActive?: boolean;
};
export function CanvasObjectNode({ data, selected }: NodeProps<Node<ObjectData>>) {
  const { node, readOnly, onUpdate } = data, object = objectOf(node)!;
  const editable = !readOnly && !node.locked;
  const structure = structureOf(node);
  const annotation = object.kind === "text" && Boolean(object.annotation);
  const appearance = normalizedObjectStyle(object);
  const outline = envelopeBinding(object);
  const topLeft = outline ? object.points.reduce((best,[x,y]) => y < 1 ? Math.min(x,best) : best, object.viewWidth) : 0;
  const labelX = topLeft > object.viewWidth/2 ? topLeft : Math.max(6,topLeft-136);
  const style: CSSProperties = { color: annotation && object.color === "#256b5b" ? "inherit" : object.color, fontSize: annotation && object.fontSize === 18 ? "inherit" : object.fontSize, fontWeight: object.bold ? 700 : 400, fontStyle: object.italic ? "italic" : "normal", textDecoration: object.underline ? "underline" : "none", textAlign: object.align };
  return <div style={{transform:`rotate(${Number.isFinite(object.rotation) ? object.rotation : 0}deg)`}} className={`free-object${annotation ? " canvas-text-annotation" : ""}${node.locked ? " is-locked" : ""}${data.objectTextEditKey ? " is-text-editing" : ""}`} data-object-kind={object.kind} onDoubleClick={event=>{event.stopPropagation();if(editable && !data.objectTextEditKey)data.onObjectEdit?.(node.id);}}>
    {outline && <input className="canvas-outline-title nodrag nopan" aria-label="包络名称" readOnly={!editable}
      style={{color:object.color,left:labelX,width:Math.min(240,Math.max(80,node.title.length*14+24))}}
      value={node.title} maxLength={255} onChange={event=>onUpdate(node.id,{title:event.target.value})}
      onDoubleClick={event=>event.stopPropagation()} onKeyDown={event=>{event.stopPropagation();if(event.key==="Enter"&&!event.nativeEvent.isComposing)event.currentTarget.blur();}}/>}
    {annotation && <span className="canvas-concise-drag" title="拖动标注">⋮⋮</span>}
    <NodeResizer isVisible={Boolean(selected && editable && !envelopeBinding(object) && !data.objectGroupActive && !data.objectTextEditKey)} minWidth={24} minHeight={24} maxWidth={5000} maxHeight={5000} onResizeEnd={(_,p)=>onUpdate(node.id,{x:p.x,y:p.y,width:p.width,height:p.height})} />
    {object.kind === "text" ? <><div className="free-text-background" aria-hidden="true" style={{background:object.fill,opacity:appearance.fillOpacity}}/><div className="free-text" style={style}><div className="free-text-content" style={{marginTop:appearance.verticalAlign === "top" ? 0 : "auto",marginBottom:appearance.verticalAlign === "middle" ? "auto" : 0}}>
      {structure ? <div style={{opacity:appearance.colorOpacity}}><CanvasStructureContent key={data.objectTextEditKey || 'view'} nodeId={node.id} sessionKey={data.objectTextEditKey} onRegisterCommit={data.onRegisterEditorCommit} kind={structure} content={node.content} editing={Boolean(data.objectTextEditKey)} editable={editable}
        onActivity={data.onEditingActivity} onChange={content => { if (data.objectTextEditKey) data.onCommitObjectText(node.id, data.objectTextEditKey, content); else if (editable) onUpdate(node.id, { content }); }}
        onFinish={restoreFocus => { if (data.objectTextEditKey) data.onFinishObjectTextEdit(node.id, data.objectTextEditKey, restoreFocus); }}/></div> : data.objectTextEditKey ? <div style={{opacity:appearance.colorOpacity}} data-on-canvas={object.fill === "transparent" || object.fill === "none" || appearance.fillOpacity === 0}><CanvasInlineTextEditor key={data.objectTextEditKey}
        nodeId={node.id} sessionKey={data.objectTextEditKey} content={node.content} readOnly={!editable}
        onCommit={data.onCommitObjectText} onFinish={data.onFinishObjectTextEdit} onActivity={data.onEditingActivity} onRegisterCommit={data.onRegisterEditorCommit}/></div>
        : <span style={{opacity:appearance.colorOpacity}} data-on-canvas={object.fill === "transparent" || object.fill === "none" || appearance.fillOpacity === 0}>{node.content || "双击输入文字"}</span>}
      {object.annotation?.ai && <small className="annotation-ai-badge" aria-label={t("引领标注")} title={t("引领标注")}>{"<L>"}</small>}</div></div></>
      : <ObjectPicture object={object} />}
    <Handle type="target" position={Position.Left} /><Handle type="source" position={Position.Right} />
  </div>;
}

export type CanvasDrawingTool = Exclude<ObjectKind, "envelope"> | "eraser";
const tools = [{kind:"pen",Icon:Pencil,label:"画笔"},{kind:"eraser",Icon:Eraser,label:"橡皮"},{kind:"line",Icon:Minus,label:"直线"},{kind:"arrow",Icon:MoveUpRight,label:"箭头"},{kind:"rectangle",Icon:Square,label:"矩形"},{kind:"ellipse",Icon:Circle,label:"椭圆"},{kind:"diamond",Icon:Diamond,label:"菱形"},{kind:"triangle",Icon:Triangle,label:"三角形"},{kind:"text",Icon:Type,label:"文本"}] as const;
export function CanvasObjectTools({ tool, setTool, onUndo, onRedo, style, onStyle, autoShape, onAutoShape, onCreate }: {
  tool: CanvasDrawingTool | null; setTool: (value: CanvasDrawingTool | null)=>void;
  style: ObjectStyle; onStyle: (style: ObjectStyle)=>void; autoShape: boolean; onAutoShape: (value: boolean)=>void;
  onUndo?:()=>void; onRedo?:()=>void;
  onCreate: (node: CanvasNode) => void;
}) {
  const shortcuts = useShortcutBindings();
  const anchor = useRef<HTMLDivElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [structuresOpen, setStructuresOpen] = useState(false);
  useEffect(() => { if (tool) setStructuresOpen(false); }, [tool]);
  useEffect(() => setSettingsOpen(tool !== null && tool !== 'eraser' && tool !== 'text'), [tool]);
  const supportsSettings = tool !== null && tool !== 'eraser' && tool !== 'text';
  return <div ref={anchor} className="canvas-object-tools nodrag nopan nowheel" role="toolbar" aria-label="绘写工具">
    <span className="object-tool-section-title">绘写工具</span>
    <div className="object-tool-grid">{tools.map(({kind,Icon,label})=><button key={kind} title={shortcutTitle(label, `canvas.${kind}`, shortcuts) + (kind === "eraser" ? "：点击或拖过整笔涂画、图形，松开擦除" : "")} aria-label={label} aria-pressed={tool===kind} aria-expanded={kind !== 'eraser' && kind !== 'text' ? tool === kind && settingsOpen : undefined} onClick={()=>{setStructuresOpen(false);if(tool === kind && supportsSettings) setSettingsOpen(value => !value); else {setSettingsOpen(false);setTool(tool === kind ? null : kind);}}}><Icon size={17}/><span>{label}</span></button>)}<button data-structure-trigger aria-label={t('特别结构')} title={t('特别结构')} aria-expanded={structuresOpen} aria-pressed={structuresOpen} onClick={() => { setTool(null); setSettingsOpen(false); setStructuresOpen(value => !value); }}><PanelsTopLeft size={17}/><span>{t('特别结构')}</span></button></div>
    {structuresOpen && <CanvasStructurePicker anchor={anchor} style={style} onCreate={onCreate} onClose={() => setStructuresOpen(false)}/>}
    <CanvasDrawingSettings style={style} onStyle={onStyle} autoShape={autoShape} onAutoShape={onAutoShape} pen={tool === 'pen'} open={supportsSettings && settingsOpen} onClose={() => setSettingsOpen(false)} anchor={anchor}/>
    <div className="object-history-tools"><button title={shortcutTitle("选择对象", "canvas.select", shortcuts)} aria-label="选择对象" onClick={()=>setTool(null)}><MousePointer2 size={16}/></button><button title={shortcutTitle("撤销", "canvas.undo", shortcuts)} aria-label="撤销" aria-keyshortcuts={shortcutAria("canvas.undo", shortcuts)} disabled={!onUndo} onClick={onUndo}><Undo2 size={16}/></button><button title={shortcutTitle("重做", "canvas.redo", shortcuts)} aria-label="重做" aria-keyshortcuts={shortcutAria("canvas.redo", shortcuts)} disabled={!onRedo} onClick={onRedo}><Redo2 size={16}/></button></div>
  </div>;
}

/** The drawing surface lives beside the centered dock, so it covers the viewport. */
export function CanvasDrawingSurface({tool,setTool,style,autoShape,onCreate,onErase,onContextMenu}:{tool:CanvasDrawingTool|null;setTool:(value:CanvasDrawingTool|null)=>void;style:ObjectStyle;autoShape:boolean;onCreate:(node:CanvasNode)=>void;onErase:(ids:string[])=>void;onContextMenu:(event:MouseEvent<HTMLDivElement>)=>void}) {
  const flow = useReactFlow();
  const shortcuts = useShortcutBindings();
  const stroke = useRef<[number,number][]>([]);
  const [preview,setPreview] = useState<CanvasNode|null>(null);
  useEffect(()=>{stroke.current=[];setPreview(null);},[tool]);
  const pointAt=(clientX:number,clientY:number,shift:boolean):[number,number]=>{
    const p=flow.screenToFlowPosition({x:clientX,y:clientY}),start=stroke.current[0];
    if(!shift||!start||tool==="pen"||tool==="text")return[p.x,p.y];
    const dx=p.x-start[0],dy=p.y-start[1];
    if(tool==="line"||tool==="arrow") {const angle=Math.round(Math.atan2(dy,dx)/(Math.PI/4))*Math.PI/4,length=Math.hypot(dx,dy);return[start[0]+Math.cos(angle)*length,start[1]+Math.sin(angle)*length];}
    const length=Math.max(Math.abs(dx),Math.abs(dy));return[start[0]+(dx<0?-length:length),start[1]+(dy<0?-length:length)];
  };
  if (tool === "eraser") return <CanvasEraserSurface onErase={onErase} onContextMenu={onContextMenu} />;
  return tool ? <div className="canvas-draw-surface nodrag nopan" tabIndex={0} aria-label="绘制区域" onContextMenu={event=>{event.preventDefault();event.stopPropagation();stroke.current=[];setPreview(null);onContextMenu(event);}}
      onKeyDown={event=>{if(event.key==="Escape"||matchesShortcut(event.nativeEvent,"canvas.undo",shortcuts)||matchesShortcut(event.nativeEvent,"canvas.redo",shortcuts)){if(stroke.current.length){stroke.current=[];setPreview(null);event.preventDefault();event.stopPropagation();}}}}
      onPointerDown={e=>{if(e.button!==0)return;e.stopPropagation();e.preventDefault();e.currentTarget.focus();e.currentTarget.setPointerCapture(e.pointerId);const p=flow.screenToFlowPosition({x:e.clientX,y:e.clientY});stroke.current=[[p.x,p.y]];}}
      onPointerMove={e=>{e.stopPropagation();if(!stroke.current.length)return;const point=pointAt(e.clientX,e.clientY,e.shiftKey),points=stroke.current;
        if(tool==="pen"){if(points.length<2000)points.push(point);}else points.splice(1,points.length,point);setPreview(createObject(tool,points,style));}}
      onPointerUp={e=>{e.stopPropagation();if(!stroke.current.length)return;
        const points=stroke.current,point=pointAt(e.clientX,e.clientY,e.shiftKey);
        if(tool!=="pen"&&tool!=="text") {if(Math.hypot(point[0]-points[0][0],point[1]-points[0][1])<3)points.splice(1,points.length,[points[0][0]+160,points[0][1]+100]);else points.splice(1,points.length,point);}
        if(tool === 'pen' && points.length < 2000 && Math.hypot(point[0]-points[points.length-1][0],point[1]-points[points.length-1][1]) > .1) points.push(point);
        const node=tool === 'pen' ? createPenDrawing(points,style,autoShape && !e.altKey) : createObject(tool,points,style);stroke.current=[];setPreview(null);onCreate(node);e.currentTarget.releasePointerCapture(e.pointerId);if(tool!=="pen")setTool(null);}}
      onPointerCancel={()=>{stroke.current=[];setPreview(null);}} onLostPointerCapture={()=>{stroke.current=[];setPreview(null);}}>
      {preview && <div className="object-draw-preview" style={{left:flow.flowToScreenPosition({x:preview.x,y:preview.y}).x,top:flow.flowToScreenPosition({x:preview.x,y:preview.y}).y,width:preview.width!*flow.getZoom(),height:preview.height!*flow.getZoom()}}><ObjectPicture object={objectOf(preview)!}/></div>}
    </div> : null;
}

export function CanvasObjectProperties({node,onApply,onClose}:{node:CanvasNode;onApply:(patch:Partial<CanvasNode>)=>void;onClose:()=>void}) {
  const object=objectOf(node)!;
  const dialogRef=useRef<HTMLElement>(null);
  const previousFocus=useRef(document.activeElement instanceof HTMLElement?document.activeElement:null);
  const [draft,setDraft]=useState({...object,...normalizedObjectStyle(object)});
  const [text,setText]=useState(node.content);
  const isText=object.kind==="text";
  const hasFill=applicableObjectStyleKeys(object).includes("fill");
  useEffect(()=>{
    const dialog=dialogRef.current;
    if(dialog&&!dialog.contains(document.activeElement))dialog.querySelector<HTMLElement>("textarea,button")?.focus();
    return()=>{
      const target=previousFocus.current?.isConnected?previousFocus.current:document.querySelector<HTMLElement>(".canvas-left-dock button");
      target?.focus({preventScroll:true});
    };
  },[]);
  const patch=(value:Partial<ObjectStyle>)=>setDraft(current=>({...current,...value}));
  return <div className="confirm-backdrop object-properties-backdrop" onMouseDown={onClose}>
    <section ref={dialogRef} className="confirm-dialog canvas-object-properties nodrag nopan nowheel" role="dialog" aria-modal="true" aria-labelledby="object-properties-title" onMouseDown={e=>e.stopPropagation()} onKeyDown={e=>{
      e.stopPropagation();
      if(e.key==="Escape"){e.preventDefault();onClose();return;}
      if(e.key!=="Tab")return;
      const focusable=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex="0"]')).filter(element=>element.getClientRects().length>0);
      const first=focusable[0],last=focusable[focusable.length-1];
      if(!first)return;
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
    }}>
      <button type="button" className="dialog-close" aria-label="关闭对象编辑" autoFocus={!isText} onClick={onClose}><X size={18}/></button>
      <h2 id="object-properties-title">{isText?"编辑文本":"编辑图形"}</h2>
      <form onSubmit={e=>{e.preventDefault();onApply({...(isText?{content:text,title:text.trim().slice(0,80)||"自由文本"}:{}),media:objectMedia(node,draft)});onClose();}}>
        {isText && <textarea autoFocus aria-label="自由文本内容" rows={5} maxLength={100000} value={text} onChange={e=>setText(e.target.value)} placeholder="输入文字…"/>}
        <div className="object-property-grid">
          <label>{isText?"文字颜色":"线条颜色"}<input aria-label="文本与线条颜色" type="color" value={draft.color} onChange={e=>patch({color:e.target.value})}/></label>
          {hasFill && <label>填充<input aria-label="对象底色" type="color" value={["transparent","none"].includes(draft.fill)?"#fff1a8":draft.fill} onChange={e=>patch({fill:e.target.value})}/><button type="button" aria-label="透明底色" aria-pressed={["transparent","none"].includes(draft.fill)} onClick={()=>patch({fill:"transparent"})}>透明</button></label>}
          <label>{isText?"文字不透明度":"线条不透明度"}<input aria-label={isText?"文字不透明度":"线条不透明度"} type="number" min="0" max="100" value={Math.round(draft.colorOpacity*100)} onChange={e=>patch({colorOpacity:Math.max(0,Math.min(100,Number(e.target.value)))/100})}/><span>%</span></label>
          {hasFill && <label>填充不透明度<input aria-label="填充不透明度" type="number" min="0" max="100" value={Math.round(draft.fillOpacity*100)} onChange={e=>patch({fillOpacity:Math.max(0,Math.min(100,Number(e.target.value)))/100})}/><span>%</span></label>}
          {isText ? <label>字号<input aria-label="字号" type="number" min="10" max="160" value={draft.fontSize} onChange={e=>patch({fontSize:Math.max(10,Math.min(160,Number(e.target.value)))})}/></label> : <label>线宽<input aria-label="线宽" type="number" min="1" max="24" value={draft.strokeWidth} onChange={e=>patch({strokeWidth:Math.max(1,Math.min(24,Number(e.target.value)))})}/></label>}
          {isText && <label>对齐<select aria-label="文本对齐" value={draft.align} onChange={e=>patch({align:e.target.value as ObjectStyle["align"]})}><option value="left">左对齐</option><option value="center">居中</option><option value="right">右对齐</option></select></label>}
          {isText && <label>框内位置<select aria-label="文本垂直对齐" value={draft.verticalAlign} onChange={e=>patch({verticalAlign:e.target.value as ObjectStyle["verticalAlign"]})}><option value="top">靠上</option><option value="middle">垂直居中</option><option value="bottom">靠下</option></select></label>}
        </div>
        {isText && <div className="object-format-buttons"><button type="button" aria-label="加粗" aria-pressed={draft.bold} onClick={()=>patch({bold:!draft.bold})}><b>B</b></button><button type="button" aria-label="斜体" aria-pressed={draft.italic} onClick={()=>patch({italic:!draft.italic})}><i>I</i></button><button type="button" aria-label="下划线" aria-pressed={draft.underline} onClick={()=>patch({underline:!draft.underline})}><u>U</u></button></div>}
        <footer><button className="secondary-button inline" type="button" onClick={onClose}>取消</button><button className="primary-button inline" type="submit">完成</button></footer>
      </form>
    </section>
  </div>;
}
