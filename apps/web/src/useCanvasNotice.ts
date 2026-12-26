import { useCallback, useEffect, useLayoutEffect, useState } from "react";

type Notice = { message: string; kind: "info" | "error" };

export function useCanvasNotice(scope: string) {
  const [current, setCurrent] = useState<Notice | null>(null);
  const setNotice = useCallback((message: string) => {
    // A new object also restarts the timer for repeated identical messages.
    setCurrent(message ? { message, kind: "info" } : null);
  }, []);
  const setError = useCallback((message: string) => {
    setCurrent(message ? { message, kind: "error" } : null);
  }, []);

  useLayoutEffect(() => { setCurrent(null); }, [scope]);
  useEffect(() => {
    if (!current || current.kind === "error") return;
    const timeout = window.setTimeout(() => {
      setCurrent(latest => latest === current ? null : latest);
    }, 3000);
    return () => window.clearTimeout(timeout);
  }, [current]);

  return { notice: current?.message ?? "", noticeKind: current?.kind, setNotice, setError };
}
