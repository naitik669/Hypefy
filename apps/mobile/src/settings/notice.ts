import { useEffect, useState } from "react";

export type NoticeKind = "success" | "error" | "plain";

/** How long each kind stays: the web ToastProvider's DURATION, copied. */
export const NOTICE_MS: Record<NoticeKind, number> = { success: 2200, error: 3000, plain: 1800 };

/** A notice that clears itself; see NoticeStrip in ./controls. */
export function useNotice(): [string | null, (text: string, kind?: NoticeKind) => void] {
  const [notice, setNotice] = useState<{ text: string; kind: NoticeKind } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS[notice.kind]);
    return () => clearTimeout(timer);
  }, [notice]);
  return [notice?.text ?? null, (text, kind = "plain") => setNotice({ text, kind })];
}
