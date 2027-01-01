import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { StudyReadingReceipt } from "@co-growth/contracts/study";
import type { StudyReadingStart } from "@co-growth/contracts/study";
export type StudySessionPort={
  startReading(cardId: string, signal: AbortSignal): Promise<StudyReadingStart>;
  finishReading(cardId: string, readingId: string, signal: AbortSignal): Promise<StudyReadingReceipt>;
};

type Indicator = { cardId: string; phase: "waiting" | "reading" | "saving" | "done" | "credited" | "failed"; duration?: number; gained?: number };
type Visit = { cardId: string; element: HTMLElement; start: AbortController; timer?: number; observer?: IntersectionObserver };

export function useBoardReading(enabled: boolean, port: StudySessionPort, onRead: (receipt: StudyReadingReceipt) => void) {
  const active = useRef<Visit | null>(null);
  const saving = useRef(new Set<AbortController>());
  const receive = useRef(onRead);
  const [indicator, setIndicator] = useState<Indicator | null>(null);
  useLayoutEffect(() => { receive.current = onRead; }, [onRead]);

  const end = useCallback((cardId?: string) => {
    const visit = active.current;
    if (!visit || (cardId !== undefined && visit.cardId !== cardId)) return;
    active.current = null;
    clearTimeout(visit.timer);
    visit.start.abort();
    visit.observer?.disconnect();
    setIndicator(null);
  }, []);

  useLayoutEffect(() => {
    if (!enabled) return;
    const stop = () => end();
    const visibility = () => { if (document.hidden) stop(); };
    const outside = (event: PointerEvent) => {
      if (active.current && !active.current.element.contains(event.target as Node)) stop();
    };
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("pointerdown", outside, true);
    return () => {
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("pointerdown", outside, true);
      stop();
    };
  }, [enabled, end]);

  useLayoutEffect(() => () => {
    for (const request of saving.current) request.abort();
    saving.current.clear();
  }, []);

  const begin = useCallback((cardId: string, element: HTMLElement) => {
    if (!enabled || document.hidden || !document.hasFocus() || active.current?.cardId === cardId) return;
    end();
    const visit: Visit = { cardId, element, start: new AbortController() };
    active.current = visit;
    const show = (state: Omit<Indicator, "cardId">) => {
      if (active.current === visit) setIndicator({ cardId, ...state });
    };
    show({ phase: "waiting" });
    visit.observer = new IntersectionObserver(entries => {
      if (active.current === visit && !entries[0]?.isIntersecting) end(cardId);
    });
    visit.observer.observe(element);

    async function finish(readingId: string) {
      if (active.current !== visit || document.hidden || !document.hasFocus()) return;
      const rect = element.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= innerHeight || rect.right <= 0 || rect.left >= innerWidth) { end(cardId); return; }
      show({ phase: "saving" });
      // A completed dwell can finish saving after the pointer leaves. Changing accounts cancels it.
      const request = new AbortController();
      saving.current.add(request);
      try {
        let receipt: StudyReadingReceipt;
        try { receipt = await port.finishReading(cardId, readingId, request.signal); }
        catch (error) {
          const status = (error as { status?: number }).status;
          if (request.signal.aborted || (status && status < 500)) throw error;
          receipt = await port.finishReading(cardId, readingId, request.signal);
        }
        if (!request.signal.aborted) { receive.current(receipt); show({ phase: "done", gained: receipt.gained }); }
      } catch { if (!request.signal.aborted) show({ phase: "failed" }); }
      finally { saving.current.delete(request); }
    }

    // Crossing a card on the way to another does not open a server-side reading.
    visit.timer = window.setTimeout(async () => {
      try {
        const reading = await port.startReading(cardId, visit.start.signal);
        if (active.current !== visit) return;
        if (reading.already_read_today) { show({ phase: "credited" }); return; }
        show({ phase: "reading", duration: reading.duration_ms });
        visit.timer = window.setTimeout(() => void finish(reading.reading_id), reading.duration_ms);
      } catch { if (!visit.start.signal.aborted) show({ phase: "failed" }); }
    }, 180);
  }, [enabled, end, port]);

  return { begin, end, indicator };
}
