import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, Columns3, ListTodo, Minus, Plus, Rows3, Table2, Waypoints, X } from 'lucide-react';
import { useReactFlow } from '@xyflow/react';
import { t } from './i18n';
import type { CanvasNode } from './types';
import type { ObjectStyle } from './canvasObjects';
import { createStructure, structureLabels, structureRows, structureTable, structureTasks, writeStructureTasks, type StructureKind } from './canvasStructures';
import './canvasStructures.css';

const choices = [['table', Table2], ['todo', ListTodo], ['timeline', Waypoints], ['calendar', CalendarDays]] as const;
export function CanvasStructurePicker({ anchor, style, onCreate, onClose }: { anchor: RefObject<HTMLDivElement | null>; style: ObjectStyle; onCreate: (node: CanvasNode) => void; onClose: () => void }) {
  const flow = useReactFlow(), panel = useRef<HTMLDivElement>(null);
  const [kind, setKind] = useState<StructureKind>('table'), [rows, setRows] = useState(3), [columns, setColumns] = useState(3);
  const now = new Date();
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
  const [error, setError] = useState('');
  const surface = anchor.current?.closest<HTMLElement>('.react-flow');
  useLayoutEffect(() => {
    if (!surface || !panel.current || !anchor.current) return;
    const dock = anchor.current.closest<HTMLElement>('.canvas-left-dock') || anchor.current;
    let previousHeight = 0;
    const place = () => {
      const bounds = surface.getBoundingClientRect(), source = dock.getBoundingClientRect(), el = panel.current!;
      const viewport = window.visualViewport;
      const left = Math.max(bounds.left, viewport?.offsetLeft ?? 0) + 8;
      const right = Math.min(bounds.right, (viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth)) - 8;
      const toolbar = surface.parentElement?.querySelector('.canvas-editor-toolbar')?.getBoundingClientRect();
      const top = Math.max(bounds.top, viewport?.offsetTop ?? 0, toolbar?.bottom ?? 0) + 8;
      const bottom = Math.min(bounds.bottom, (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight)) - 8;
      el.style.width = `${Math.max(120, Math.min(248, right - left))}px`;
      el.style.maxHeight = `${Math.max(60, bottom - top)}px`;
      el.style.left = `${Math.max(left, Math.min(source.right + 8, right - el.offsetWidth)) - bounds.left}px`;
      el.style.top = `${Math.max(top, Math.min(source.top, bottom - el.offsetHeight)) - bounds.top}px`;
      // A soft keyboard can shrink the picker after focus. Scroll only its contents.
      const height = el.clientHeight;
      const input = document.activeElement;
      if (height > 0 && height < previousHeight && input instanceof HTMLInputElement && el.contains(input)) {
        const box = el.getBoundingClientRect(), field = input.getBoundingClientRect();
        if (field.bottom > box.bottom || field.top < box.top) {
          el.scrollTop += field.top - box.top - (height - field.height) / 2;
        }
      }
      previousHeight = height;
    };
    place();
    const observer = new ResizeObserver(place); observer.observe(surface); observer.observe(dock); observer.observe(panel.current);
    window.addEventListener('resize', place); window.visualViewport?.addEventListener('resize', place); window.visualViewport?.addEventListener('scroll', place); dock.addEventListener('scroll', place);
    return () => { observer.disconnect(); window.removeEventListener('resize', place); window.visualViewport?.removeEventListener('resize', place); window.visualViewport?.removeEventListener('scroll', place); dock.removeEventListener('scroll', place); };
  }, [surface, anchor]);
  if (!surface) return null;
  const close = () => { onClose(); anchor.current?.querySelector<HTMLButtonElement>('[data-structure-trigger]')?.focus(); };
  return createPortal(<div ref={panel} role="dialog" aria-label={t('特别结构')} className="canvas-structure-picker drawing-floating-panel nodrag nopan nowheel" onPointerDown={e => e.stopPropagation()} onContextMenu={e => e.stopPropagation()} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); close(); } }}>
    <header><strong>{t('特别结构')}</strong><button aria-label={t('关闭特别结构')} onClick={close}><X size={16}/></button></header>
    <div className="structure-choices">{choices.map(([value, Icon]) => <button autoFocus={value === 'table'} key={value} aria-pressed={kind === value} onClick={() => { setKind(value); setError(''); }}><Icon size={20}/>{t(structureLabels[value])}</button>)}</div>
    <div className={`structure-preview preview-${kind}`} aria-hidden="true">{kind === 'table' ? '┌────┬────┬────┐\n├────┼────┼────┤\n└────┴────┴────┘' : kind === 'todo' ? '☑  完成事项\n☐  下一步\n☐  新的想法' : kind === 'timeline' ? '●  开始\n│\n●  下一阶段\n│\n●  完成' : '一  二  三  四  五  六  日\n1   2   3   4   5   6   7\n8   9  10  11  12  13  14'}</div>
    {kind === 'calendar' ? <label>{t('月份')}<input aria-label={t('月份')} type="month" min="1000-01" max="9999-12" value={month} onChange={e => setMonth(e.target.value)}/></label> : <label>{t(kind === 'table' ? '数据行数' : '事项数量')}<input type="number" min={1} max={12} value={rows} onChange={e => setRows(Number(e.target.value))}/></label>}
    {kind === 'table' && <label>{t('列数')}<input type="number" min={1} max={8} value={columns} onChange={e => setColumns(Number(e.target.value))}/></label>}
    <p>{t('双击编辑内容，文字可搜索并加入 AI 上文。')}</p>
    {error && <p role="alert">{error}</p>}
    <button className="structure-insert" onClick={() => {
      try {
        if (kind === 'calendar' && !month) { setError(t('请选择有效月份')); return; }
        const bounds = surface.getBoundingClientRect();
        const node = createStructure(kind, { x: 0, y: 0 }, style, { rows, columns, month });
        const center = flow.screenToFlowPosition({ x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 });
        onClose(); onCreate({ ...node, x: center.x - node.width! / 2, y: center.y - node.height! / 2 });
      } catch { setError(t('请选择有效月份')); }
    }}>{t('插入画布')}</button>
  </div>, surface);
}

type StructureDraft = { rows: string[][]; tasks: ReturnType<typeof structureTasks> };

/** Keep native input and IME drafts local, just like the ordinary canvas text editor. */
export function CanvasStructureContent(props: { nodeId: string; sessionKey?: string; kind: StructureKind; content: string; editing: boolean; editable: boolean; onChange: (content: string) => void; onFinish: (restoreFocus?: boolean) => void; onActivity: () => void; onRegisterCommit: (id: string, commit: (() => void) | null) => void }) {
  const { nodeId, sessionKey, kind, content, editing, editable, onRegisterCommit } = props;
  const root = useRef<HTMLDivElement>(null), composing = useRef(false), pendingFinish = useRef<boolean | null>(null);
  const finishFrame = useRef(0);
  const latest = useRef(props); latest.current = props;
  const [draft, setDraft] = useState<StructureDraft>(() => ({ rows: structureRows(content), tasks: structureTasks(content) }));
  const value = useRef(draft), dirty = useRef(false), initialFocus = useRef(true);
  const heading = kind === 'calendar' ? content.split('\n').find(line => line.startsWith('### ')) || '' : '';
  const serialize = (next: StructureDraft) => kind === 'todo' ? writeStructureTasks(next.tasks) : structureTable(next.rows, heading);
  const commit = () => { if (dirty.current && latest.current.editable) latest.current.onChange(serialize(value.current)); };
  const finish = (restoreFocus = false) => {
    if (composing.current) { pendingFinish.current = restoreFocus; return; }
    pendingFinish.current = null;
    latest.current.onFinish(restoreFocus);
  };
  useLayoutEffect(() => {
    if (!editing) return;
    onRegisterCommit(nodeId, commit);
    const input = root.current?.querySelector<HTMLTextAreaElement>('textarea');
    input?.focus({ preventScroll: true });
    let frame = 0, passes = 0;
    const settle = () => {
      if (!initialFocus.current || !latest.current.editable) return;
      if (document.activeElement !== input) input?.focus({ preventScroll: true });
      if (++passes < 2) frame = requestAnimationFrame(settle);
      else initialFocus.current = false;
    };
    frame = requestAnimationFrame(settle);
    return () => { cancelAnimationFrame(frame); cancelAnimationFrame(finishFrame.current); onRegisterCommit(nodeId, null); };
  }, [editing, nodeId, sessionKey, onRegisterCommit]);
  useLayoutEffect(() => {
    if (!editing) return;
    const outside = (event: PointerEvent) => {
      initialFocus.current = false;
      const target = event.target;
      if (target instanceof Element && !root.current?.contains(target) && !target.closest('[data-canvas-object-style-ui]')) finish(false);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [editing]);
  const change = (next: StructureDraft) => {
    if (!editable) return;
    initialFocus.current = false;
    value.current = next; dirty.current = true; setDraft(next); latest.current.onActivity();
    if (!editing) latest.current.onChange(serialize(next));
  };
  const focusedCell = useRef<{row:number; column:number} | null>(null);
  const current = editing ? draft : { rows: structureRows(content), tasks: structureTasks(content) };
  const { rows, tasks } = current;
  const field = (text: string, label: string, update: (text: string) => void) => editing ? <textarea data-canvas-object-inline-editor aria-label={label} value={text} rows={2} readOnly={!editable} onFocus={e => {
    const cell = e.currentTarget.closest('td,th') as HTMLTableCellElement | null;
    const row = e.currentTarget.closest('tr,li');
    if (row?.parentElement) focusedCell.current = {row:Array.from(row.parentElement.children).indexOf(row), column:cell?.cellIndex ?? 0};
  }} onChange={e => update(e.target.value)}/> : <span>{text || '\u00a0'}</span>;
  return <div ref={root} className={`canvas-structure-content structure-${kind}${editing ? ' nodrag nopan nowheel' : ''}`} data-structure-kind={kind}
    onPointerDown={e => { if (editing) e.stopPropagation(); }} onMouseDown={e => { if (editing) e.stopPropagation(); }}
    onClick={e => { if (editing) e.stopPropagation(); }} onDoubleClick={e => { if (editing) e.stopPropagation(); }}
    onPaste={e => { if (editing) e.stopPropagation(); }} onContextMenu={e => { if (editing) e.stopPropagation(); }}
    onCompositionStart={() => { composing.current = true; initialFocus.current = false; }} onCompositionEnd={() => {
      composing.current = false;
      // The final input event may follow compositionend. Let it update the draft first.
      if (pendingFinish.current !== null) finishFrame.current = requestAnimationFrame(() => { if (pendingFinish.current !== null) finish(pendingFinish.current); });
    }}
    onKeyDown={e => { if (!editing) return; initialFocus.current = false; e.stopPropagation(); if (!composing.current && !e.nativeEvent.isComposing && e.keyCode !== 229 && (e.key === 'Escape' || e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); finish(true); } }}>
    {heading && <h3>{heading.slice(4)}</h3>}
    {kind === 'todo' ? <ul>{tasks.map((task, i) => <li key={i} data-done={task.done}><input className="nodrag nopan" type="checkbox" aria-label={`${t('完成事项')} ${i + 1}`} checked={task.done} disabled={!editable} onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} onChange={e => change({ ...current, tasks: tasks.map((item, j) => j === i ? { ...item, done: e.target.checked } : item) })}/>{field(task.text, `${t('事项')} ${i + 1}`, text => change({ ...current, tasks: tasks.map((item, j) => j === i ? { ...item, text } : item) }))}</li>)}</ul>
      : kind === 'timeline' ? <ol>{rows.slice(1).map((row, i) => <li key={i}><div className="timeline-time">{field(row[0] || '', `${t('时间')} ${i + 1}`, text => change({ ...current, rows: rows.map((r, j) => j === i + 1 ? [text, r[1] || ''] : r) }))}</div><div>{field(row[1] || '', `${t('事项')} ${i + 1}`, text => change({ ...current, rows: rows.map((r, j) => j === i + 1 ? [r[0], text] : r) }))}</div></li>)}</ol>
      : <table><tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => { const Tag = i === 0 ? 'th' : 'td'; return <Tag key={j}>{field(cell, `${t('单元格')} ${i + 1}-${j + 1}`, text => change({ ...current, rows: rows.map((r, ri) => ri === i ? r.map((c, ci) => ci === j ? text : c) : r) }))}</Tag>; })}</tr>)}</tbody></table>}
    {editing && <footer>
      {kind !== 'calendar' && <button type="button" aria-label={t('添加一行')} title={t('添加一行')}
        onClick={() => kind === 'todo' ? change({ ...current, tasks: [...tasks, { done: false, text: '' }] }) : change({ ...current, rows: [...rows, Array(rows[0]?.length || 2).fill('')] })}>
        {kind === 'timeline' ? t('添加一行') : <><Plus size={13}/><Rows3 size={16}/></>}
      </button>}
      {kind === 'table' && <button type="button" aria-label={t('添加一列')} title={t('添加一列')}
        onClick={() => change({ ...current, rows: rows.map(row => [...row, '']) })}><Plus size={13}/><Columns3 size={16}/></button>}
      {(kind === 'table' || kind === 'todo') && <button type="button" aria-label={t('删除当前行')} title={t('删除当前行')}
        disabled={kind === 'table' ? rows.length <= 1 : !tasks.length} onClick={() => {
          const values = kind === 'todo' ? tasks : rows, index = Math.min(focusedCell.current?.row ?? values.length-1, values.length-1);
          if (kind === 'todo') change({...current, tasks:tasks.filter((_, i) => i !== index)});
          else change({...current, rows:rows.filter((_, i) => i !== index)});
        }}><Minus size={13}/><Rows3 size={16}/></button>}
      {kind === 'table' && <button type="button" aria-label={t('删除当前列')} title={t('删除当前列')}
        disabled={(rows[0]?.length || 0) <= 1} onClick={() => {
          const index = Math.min(focusedCell.current?.column ?? rows[0].length-1, rows[0].length-1);
          change({...current, rows:rows.map(row => row.filter((_, i) => i !== index))});
        }}><Minus size={13}/><Columns3 size={16}/></button>}
      {(kind === 'timeline' || kind === 'calendar') && <button type="button" onClick={() => finish(true)}>{t('完成编辑')}</button>}
    </footer>}
  </div>;
}
