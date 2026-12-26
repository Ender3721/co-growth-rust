import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { EdgeLabelRenderer, EdgeText } from "@xyflow/react";
import { ArrowLeftRight, ArrowRight, Minus } from "lucide-react";
import { CanvasContextMenuSurface } from "./CanvasContextMenuSurface";
import { t } from "./i18n";
import type { RelationAction } from "./graphRelation";
import "./graphRelation.css";

export type RelationLabelActions = {
  editing: boolean;
  start(id: string): void;
  finish(id: string, label?: string): void;
  register?(key: string, commit: (() => void) | null): void;
};

type LabelProps = { id: string; x: number; y: number; label: string; limit: number; labelStyle?: CSSProperties; actions?: RelationLabelActions };

function RelationInput({ id, x, y, label, limit, actions }: LabelProps & { actions: RelationLabelActions }) {
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  const finish = useRef(actions.finish);
  finish.current = actions.finish;
  function close(save: boolean) {
    if (finished.current) return;
    finished.current = true;
    finish.current(id, save ? input.current?.value.trim() : undefined);
  }
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
    actions.register?.(`relation:${id}`, () => close(true));
    return () => actions.register?.(`relation:${id}`, null);
  }, [id, actions.register]);
  return <EdgeLabelRenderer><input ref={input} className="graph-relation-input nodrag nopan nokey"
    aria-label={t("关系描述")} defaultValue={label} maxLength={limit}
    style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
    onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}
    onBlur={() => close(true)} onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      if (event.key === "Enter" || event.key === "Escape") {
        event.preventDefault(); event.stopPropagation(); close(event.key === "Enter");
      }
    }}/></EdgeLabelRenderer>;
}

export function RelationLabel(props: LabelProps) {
  const { id, x, y, label, labelStyle, actions } = props;
  if (actions?.editing) return <RelationInput {...props} actions={actions}/>;
  if (!actions) return <EdgeText x={x} y={y} label={label} labelStyle={labelStyle}/>;
  const text = label || t("关联");
  return <EdgeText x={x} y={y} label={text} labelStyle={labelStyle} className="graph-relation-label nodrag nopan"
    role="button" tabIndex={0} aria-label={t("编辑关系描述：{0}", text)}
    onClick={event => { event.stopPropagation(); actions.start(id); }}
    onKeyDown={event => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); actions.start(id); }
    }}/>;
}

export function RelationMenu({ x, y, directed, onAction, onClose }: {
  x: number; y: number; directed?: boolean; onAction(action: RelationAction): void; onClose(): void;
}) {
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !content.current?.closest('[role="menu"]')?.contains(event.target)) onClose();
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", escape); };
  }, [onClose]);
  return <CanvasContextMenuSurface x={x} y={y} label={t("关系线操作")}>
    <div ref={content} className="graph-relation-menu">
      {directed !== false && <button role="menuitem" onClick={() => onAction("reverse")}><ArrowLeftRight size={15}/>{t("切换指向")}</button>}
      <button role="menuitem" onClick={() => onAction("toggle-directed")}>
        {directed === false ? <ArrowRight size={15}/> : <Minus size={15}/>}
        {directed === false ? t("切换为有向关系") : t("切换为无向关系")}
      </button>
    </div>
  </CanvasContextMenuSurface>;
}
