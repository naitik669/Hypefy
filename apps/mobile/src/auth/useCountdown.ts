import { useCallback, useEffect, useState } from "react";

/**
 * The web's src/lib/useCountdown.ts.
 *
 * Seconds left until a moment, for "Send a new code in 0:24". Measured
 * against the clock rather than counted down, since a page in the background
 * misses ticks.
 */
export function useCountdown(): [number, (seconds: number) => void] {
  const [until, setUntil] = useState(0);
  const [left, setLeft] = useState(0);

  useEffect(() => {
    if (!until) return;
    const id = setInterval(() => {
      const now = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setLeft(now);
      if (!now) setUntil(0);
    }, 250);
    return () => clearInterval(id);
  }, [until]);

  const start = useCallback((seconds: number) => {
    setUntil(Date.now() + seconds * 1000);
    setLeft(seconds);
  }, []);
  return [left, start];
}
