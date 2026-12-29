import { t, useUiLanguage, intlLocale } from "./i18n";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type ActivityDay = { day: string; count: number };

const DAY_MS = 24 * 60 * 60 * 1000;
const weekDayLabels = ["", "一", "", "三", "", "五", ""];

function utcDay(value: Date) {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

function dayKey(value: Date) {
  return value.toISOString().slice(0, 10);
}

export function PersonalActivityHeatmap({ activity: local, accountActivity, children }: { activity: ActivityDay[]; accountActivity?: ActivityDay[] | null; children?:ReactNode }) {
  const [showLocal, setShowLocal] = useState(false);
  const personal = accountActivity != null && !showLocal;
  const activity = personal ? accountActivity : local;
  const language = useUiLanguage();
  const model = useMemo(() => {
    const today = utcDay(new Date());
    const firstVisibleDay = new Date(today.getTime() - 364 * DAY_MS);
    const gridStart = new Date(firstVisibleDay.getTime() - firstVisibleDay.getUTCDay() * DAY_MS);
    const gridEnd = new Date(today.getTime() + (6 - today.getUTCDay()) * DAY_MS);
    const counts = new Map(activity.map((item) => [item.day.slice(0, 10), Math.max(0, Number(item.count) || 0)]));
    const cells = Array.from({ length: Math.round((gridEnd.getTime() - gridStart.getTime()) / DAY_MS) + 1 }, (_, index) => {
      const date = new Date(gridStart.getTime() + index * DAY_MS);
      const key = dayKey(date);
      return { date, key, count: counts.get(key) || 0, future: date > today || date < firstVisibleDay };
    });
    const visibleCells = cells.filter((cell) => !cell.future && cell.date >= firstVisibleDay);
    const maxCount = Math.max(1, ...visibleCells.map((cell) => cell.count));
    const months: Array<{ week: number; label: string }> = [];
    let lastMonth = -1;
    for (let week = 0; week < Math.ceil(cells.length / 7); week += 1) {
      const date = cells[week * 7]?.date;
      if (!date || date.getUTCMonth() === lastMonth) continue;
      // Skip a short partial month at the left so adjacent labels don't overlap.
      if (week === 0 && date.getUTCDate() > 20) {
        lastMonth = date.getUTCMonth();
        continue;
      }
      lastMonth = date.getUTCMonth();
      months.push({ week, label: date.toLocaleDateString(intlLocale(), { month: "short", timeZone: "UTC" }) });
    }
    return {
      cells,
      months,
      weeks: Math.ceil(cells.length / 7),
      maxCount,
      total: visibleCells.reduce((sum, cell) => sum + cell.count, 0),
      activeDays: visibleCells.filter((cell) => cell.count > 0).length
    };
  }, [activity, language]);

  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    // Grid cells can start mid-month on narrow screens. Show only whole
    // month labels, while leaving the entire year horizontally scrollable.
    const labels = scroll.querySelectorAll<HTMLElement>(".heatmap-months span");
    function align() {
      const bounds = scroll!.getBoundingClientRect();
      labels.forEach(label => {
        const box = label.getBoundingClientRect();
        label.style.visibility = box.left < bounds.left - 0.5 || box.left + label.scrollWidth > bounds.right + 0.5 ? "hidden" : "";
      });
    }
    scroll.scrollLeft = scroll.scrollWidth;
    align();
    const resize = new ResizeObserver(align);
    resize.observe(scroll);
    scroll.addEventListener("scroll", align, {passive:true});
    return () => { resize.disconnect(); scroll.removeEventListener("scroll", align); };
  }, [activity, language]);

  function level(count: number) {
    if (!count) return 0;
    const ratio = count / model.maxCount;
    if (ratio <= 0.25) return 1;
    if (ratio <= 0.5) return 2;
    if (ratio <= 0.75) return 3;
    return 4;
  }

  return <section className="personal-activity-card">
    <div className="dashboard-activity-lead"><header className="section-title compact"><div><span>PERSONAL ACTIVITY</span><h2>{t("我的成长活动")}</h2>
      <p>{personal?t("过去一年个人空间的活动，日期与网页版一致。离线时显示上次同步的记录。"):t("过去一年本机保存的版本。同步下载的内容按下载日期统计。")}</p>
    </div></header>{children}</div>
    {accountActivity!=null&&<div className="lc-activity-source" role="group" aria-label={t("记录来源")}>
      <button aria-pressed={personal} onClick={()=>setShowLocal(false)}>{t("个人活动")}</button>
      <button aria-pressed={!personal} onClick={()=>setShowLocal(true)}>{t("本机版本")}</button>
    </div>}
    <div className="activity-summary"><strong>{model.total.toLocaleString(intlLocale())}</strong><span>{language==="en"&&model.total===1?(personal?" activity":" version saved"):personal?t("次活动"):t("次版本保存")}</span><i>{model.activeDays} {language==="en"&&model.activeDays===1?"active day":t("个活跃日")}</i></div>
    <div ref={scrollRef} tabIndex={0} className="heatmap-scroll" role="img" aria-label={personal?t("过去一年共有 {0} 次活动，活跃 {1} 天", model.total, model.activeDays):t("过去一年共有 {0} 次版本保存，活跃 {1} 天", model.total, model.activeDays)}>
      <div className="heatmap-months" style={{ gridTemplateColumns: `repeat(${model.weeks}, minmax(10px, 1fr))` }}>{model.months.map((month) => <span style={{ gridColumn: month.week + 1 }} key={`${month.week}:${month.label}`}>{month.label}</span>)}</div>
      <div className="heatmap-row">
        <div className="heatmap-weekdays">{weekDayLabels.map((label, index) => <span key={index}>{t(label)}</span>)}</div>
        <div className="heatmap-grid" style={{ gridTemplateColumns: `repeat(${model.weeks}, minmax(10px, 1fr))` }}>
          {model.cells.map((cell) => <span
            className={cell.future ? "future" : `level-${level(cell.count)}`}
            key={cell.key}
            title={cell.future ? "" : t(personal?"{0} · {1} 次活动":"{0} · {1} 次版本保存", cell.date.toLocaleDateString(intlLocale(), { timeZone: "UTC" }), cell.count)}
          />)}
        </div>
      </div>
    </div>
    <footer><span className="heatmap-scroll-hint">{t("左右滚动查看全年")}</span><span>{t("少")}</span>{[0, 1, 2, 3, 4].map((value) => <i className={`level-${value}`} key={value} />)}<span>{t("多")}</span></footer>
  </section>;
}
