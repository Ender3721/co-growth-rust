import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { History, Pause, Play, SkipForward } from 'lucide-react';
import type { CanvasNode, CanvasEdge } from './types';
import { canvasGrowthElapsed, canvasGrowthFrame, canvasGrowthTimeline } from './canvasGrowth';
import { t, intlLocale } from './i18n';
import './canvasGrowth.css';

export function useCanvasGrowth(scope: string, nodes: CanvasNode[], edges: CanvasEdge[], createdAt?: string) {
  const clock = useRef({ scope, initialized: false, seen: new Set<string>(), pending: new Map<string, number>() });
  if (clock.current.scope !== scope) clock.current = { scope, initialized: false, seen: new Set(), pending: new Map() };
  const current = clock.current;
  for (const item of [...nodes.map(node => ({ key: `node:${node.id}`, date: node.createdAt })), ...edges.map(edge => ({ key: `edge:${edge.id}`, date: edge.created_at }))]) {
    if (!current.seen.has(item.key) && current.initialized && !item.date) current.pending.set(item.key, Date.now());
    current.seen.add(item.key);
  }
  current.initialized = true;
  const timeline = useMemo(() => canvasGrowthTimeline(nodes, edges, createdAt, current.pending), [scope, nodes, edges, createdAt]);
  const [state, setState] = useState<{ scope: string; nodes: CanvasNode[]; edges: CanvasEdge[]; step: number; playing: boolean } | null>(null);
  // The preview never becomes the document. Any incoming/local edit returns to live.
  const active = state?.scope === scope && state.nodes === nodes && state.edges === edges;
  const step = active ? state.step : timeline.steps.length;
  const playing = active && state.playing;
  const close = useCallback(() => setState(null), []);
  useLayoutEffect(() => { if (!active) setState(null); }, [active]);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => setState(value => {
      if (!value || value.scope !== scope || value.nodes !== nodes || value.edges !== edges) return null;
      const next = Math.min(value.step + 1, timeline.steps.length);
      return { ...value, step: next, playing: next < timeline.steps.length };
    }), 650);
    return () => window.clearTimeout(timer);
  }, [playing, step, scope, nodes, edges, timeline.steps.length]);
  return {
    active, playing, timeline, step, close,
    frame: useMemo(() => canvasGrowthFrame(timeline, step), [timeline, step]),
    open: () => setState({ scope, nodes, edges, step: timeline.steps.length, playing: false }),
    seek: (value: number) => setState({ scope, nodes, edges, step: Math.max(0, Math.min(timeline.steps.length, value)), playing: false }),
    play: () => setState({ scope, nodes, edges, step: step >= timeline.steps.length ? 0 : step, playing: !playing })
  };
}

export function CanvasGrowthControls({ value, onOpen }: { value: ReturnType<typeof useCanvasGrowth>; onOpen(): void }) {
  const { active, playing, timeline, frame, step } = value;
  const date = new Date(timeline.start + frame.elapsed);
  const dateLabel = timeline.start ? date.toLocaleString(intlLocale()) : t('初始状态');
  return <div className="canvas-growth-controls nodrag nopan nowheel" data-canvas-growth-controls="">
    <button type="button" className="canvas-growth-toggle" aria-label={t('生长回放')} title={t('按添加时间回放现有元素')} aria-expanded={active}
      onClick={() => active ? value.close() : onOpen()}><History size={16}/></button>
    {active && <>
      <div className="canvas-growth-rail" role="group" aria-label={t('生长回放控制')}>
        <button type="button" aria-label={t(playing ? '暂停回放' : '播放生长动画')} title={t('按添加顺序播放')} disabled={!timeline.steps.length} onClick={value.play}>{playing ? <Pause size={15}/> : <Play size={15}/>}</button>
        <input type="range" className="canvas-growth-slider" aria-label={t('画布生长时间轴')} aria-orientation="vertical" aria-valuetext={`${dateLabel} · ${frame.nodes.size}/${timeline.nodes.size}`}
          min={0} max={Math.max(1, timeline.steps.length)} step={1} value={step} disabled={!timeline.steps.length} onChange={event => value.seek(Number(event.target.value))}/>
        <button type="button" aria-label={t('回到最新画布')} title={t('回到最新画布')} onClick={value.close}><SkipForward size={15}/></button>
      </div>
      <div className="canvas-growth-status" role="status" title={`${dateLabel}${timeline.undated ? ` · ${t('未记录时间的元素按初始状态展示')}` : ''}`}>
        <span>{t('回放')} · {frame.nodes.size}/{timeline.nodes.size}</span><time>+{canvasGrowthElapsed(frame.elapsed)}</time><small>{t('编辑时返回最新')}</small>
      </div>
    </>}
  </div>;
}
