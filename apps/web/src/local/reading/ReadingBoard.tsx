import { readBoardPreference, saveBoardPreference } from "./boardPreferences";
import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { studyReadingDurationMs, studyReadingPoints } from "@co-growth/contracts/study";
import {Reading as Body} from "../online/Reading";
import type {Repository} from "../repository";
import { CardColumnPicker, cardColumnOptions, type CardColumns } from "../../features/presentation";
import { t } from "../../i18n";
import type { StudyCard } from "./progress";
import type { useBoardReading } from "./useBoardReading";
import "./readingBoard.css";

type Reading = ReturnType<typeof useBoardReading>;
const zoomSteps = [75, 85, 100, 115, 130, 150];

function ReadingCard({ card, reading,repo }: { card: StudyCard; reading: Reading;repo:Repository }) {
  const article=useRef<HTMLElement>(null);
  const [body,display]=useState<string>();
  const [error,fail]=useState(false);
  const {begin:start,end}=reading;
  useLayoutEffect(()=>{
    const controller=new AbortController();
    const node=article.current!;
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(item=>item.isIntersecting))return;
      observer.disconnect();
      void repo.object(card.id,controller.signal).then(item=>{
        if(controller.signal.aborted)return;
        if(item.version!==card.version||item.kind!=="card")throw Error("changed");
        display(item.content||"");
        if(node.matches(":focus-visible")||node.matches(":hover")&&matchMedia("(hover: hover)").matches)start(card.id,node);
      }).catch(()=>{if(!controller.signal.aborted)fail(true);});
    },{rootMargin:"200px 0px"});
    observer.observe(node);
    return ()=>{observer.disconnect();controller.abort();end(card.id);};
  },[card.id,card.version,repo,start,end]);
  const begin = (element: HTMLElement) => { if (body!==undefined) start(card.id, element); };
  return <article ref={article} className="study-reading-card" tabIndex={0} aria-label={card.title}
    onPointerEnter={e => { if (e.pointerType !== "touch") begin(e.currentTarget); }}
    onPointerMove={e => { if (e.pointerType !== "touch") begin(e.currentTarget); }}
    onPointerLeave={e => { if (e.pointerType !== "touch") end(card.id); }}
    onPointerUp={e => { if (e.pointerType === "touch") begin(e.currentTarget); }}
    onPointerCancel={() => end(card.id)}
    onFocus={e => { if (e.currentTarget === e.target || e.target.matches(":focus-visible")) begin(e.currentTarget); }}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) end(card.id); }}>
    <h3>{card.title}</h3>
    <small>{t("熟练度 {0}%",card.mastery)}{card.today&&" · "+t("今日已读")}</small>
    {error?<p role="alert">{t("卡片已更新，请刷新学习列表")}</p>:body===undefined?<p>{t("加载中…")}</p>:<Body body={body||t("此卡片只有标题。")}/>}
  </article>;
}

function ReadingMeter({ indicator }: { indicator: NonNullable<Reading["indicator"]> }) {
  const { phase, gained, duration } = indicator;
  const label = phase === "credited" ? t("这张卡今天已读")
    : phase === "done" ? t("熟练度 +{0}", gained ?? 0)
    : phase === "failed" ? t("阅读进度未能保存，移开后重新停留可重试")
    : t("连续阅读 {0} 秒，熟练度增加 {1} 点", studyReadingDurationMs / 1000, studyReadingPoints);
  return <span className="study-reading-meter" data-phase={phase} role="status" aria-label={label}
    style={{ "--read-time": (duration ?? studyReadingDurationMs) + "ms" } as CSSProperties}>
    <svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="11"/><circle className="study-reading-elapsed" cx="14" cy="14" r="11" pathLength="100"/></svg>
    {phase === "done" && (gained ? <b>+{gained}</b> : <Check size={11}/>)}
    {phase === "credited" && <Check size={11}/>}
    {phase === "failed" && <b>!</b>}
  </span>;
}

export function ReadingBoard({ cards, reading,repo }: { cards: StudyCard[]; reading: Reading; repo:Repository }) {
  const [columns, setColumns] = useState<CardColumns>(() => cardColumnOptions.find(v => v === readBoardPreference("columns")) ?? "auto");
  const [zoom, setZoom] = useState(() => zoomSteps.find(v => v === Number(readBoardPreference("zoom"))) ?? 100);
  const cursor = useRef<HTMLSpanElement>(null);
  function positionMeter(x: number, y: number) {
    const element = cursor.current;
    if (!element) return;
    // Leave 12 px between the pointer and the 20 px ring, including at viewport edges.
    const left = x + 32 <= innerWidth ? x + 12 : Math.max(0, x - 32);
    const top = y + 32 <= innerHeight ? y + 12 : Math.max(0, y - 32);
    element.style.transform = `translate3d(${left}px,${top}px,0)`;
  }
  function trackPointer(event: PointerEvent<HTMLElement>) {
    positionMeter(event.clientX, event.clientY);
  }
  function zoomBy(direction: number) {
    const next = zoomSteps[zoomSteps.indexOf(zoom) + direction];
    if (next) { setZoom(next); saveBoardPreference("zoom", String(next)); }
  }
  return <section className="study-reading-board" aria-label={t("概念看板")}
    onPointerOverCapture={trackPointer} onPointerMoveCapture={trackPointer} onPointerDownCapture={trackPointer} onPointerUpCapture={trackPointer}
    onFocusCapture={event => {
      if (!event.target.matches(":focus-visible") || event.target.matches(":hover")) return;
      const rect = event.target.getBoundingClientRect();
      positionMeter(Math.max(0, rect.left), Math.max(0, rect.top));
    }}>
    <div className="study-board-toolbar card-display-controls">
      <button className="card-display-button" type="button" aria-label={t("缩小卡片")} title={t("缩小卡片")} onClick={() => zoomBy(-1)} disabled={zoom === zoomSteps[0]}><Minus size={15}/></button>
      <output aria-label={t("卡片缩放")}>{zoom}%</output>
      <button className="card-display-button" type="button" aria-label={t("放大卡片")} title={t("放大卡片")} onClick={() => zoomBy(1)} disabled={zoom === zoomSteps[zoomSteps.length - 1]}><Plus size={15}/></button>
      <CardColumnPicker value={columns} onChange={value => { setColumns(value); saveBoardPreference("columns", value); }}/>
    </div>
    {cards.length ? <div className="study-reading-grid" data-columns={columns} style={{
      "--reading-columns": columns === "auto" ? undefined : Number(columns), "--reading-size": (zoom / 100) + "rem",
      "--reading-auto-width": (19 * zoom / 100) + "rem"
    } as CSSProperties}>{cards.map(card => <ReadingCard key={card.id} card={card} reading={reading} repo={repo}/>)}</div> : <p className="study-board-empty">{t("还没有加入学习的知识卡")}</p>}
    <span className="study-reading-cursor" ref={cursor}>
      {reading.indicator && <ReadingMeter key={reading.indicator.cardId} indicator={reading.indicator}/>}
    </span>
  </section>;
}
