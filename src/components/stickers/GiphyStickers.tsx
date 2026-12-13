"use client";

import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import type { GiphyResult } from "@/lib/giphy";
import { useHold } from "@/components/stickers/use-hold";

/** What one search answered: results, or why there are none. */
export type GiphyAnswer =
  | { ok: true; stickers: GiphyResult[] }
  | { ok: false; reason: "no-key" | "failed" };

/** One search of GIPHY's stickers through our own /api/gifs. "" is trending. */
export async function fetchGiphyStickers(query: string, get: typeof fetch = fetch): Promise<GiphyAnswer> {
  const q = query.trim();
  const url = `/api/gifs?type=stickers${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  try {
    const res = await get(url);
    if (res.status === 503) return { ok: false, reason: "no-key" };
    // Said, not shown as "nothing found": a dead service is not an empty search.
    if (!res.ok) return { ok: false, reason: "failed" };
    const json = (await res.json()) as { gifs?: GiphyResult[] };
    return { ok: true, stickers: json.gifs ?? [] };
  } catch {
    return { ok: false, reason: "failed" };
  }
}

const cache = new Map<string, GiphyResult[]>();

/**
 * The drawer's GIPHY shelf: a search box over GIPHY's animated cut-out
 * stickers, trending when the box is empty (Naitik's screenshot, 13 Dec).
 *
 * A tap sends the sticker straight into the chat, as a sticker — no bubble
 * — drawn from GIPHY's CDN. Holding one (or right-clicking) opens the same
 * menu as any sticker: favourites and your own packs (0238 keeps it). "Powered by GIPHY" stays at the foot, as
 * GIPHY's terms require wherever its results are shown.
 *
 * Expo has no sticker drawer yet (parity gap, recorded in StickerDrawer).
 */
export function GiphyStickers({
  onPick,
  onHold,
  get = fetch,
}: {
  onPick: (url: string, size: { w: number; h: number } | null) => void;
  /** Hold a sticker: the drawer keeps it and opens its menu. */
  onHold?: (url: string, size: { w: number; h: number } | null, el: HTMLElement) => void;
  get?: typeof fetch;
}) {
  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState<GiphyAnswer | null>(null);
  const [loading, setLoading] = useState(true);
  const gen = useRef(0);

  useEffect(() => {
    const q = query.trim();
    const mine = ++gen.current;
    const hit = cache.get(q);
    // A typed word is one search, not one per letter; a search already made
    // this session answers at once, from memory.
    const t = setTimeout(async () => {
      if (!hit) setLoading(true);
      const a: GiphyAnswer = hit ? { ok: true, stickers: hit } : await fetchGiphyStickers(q, get);
      if (gen.current !== mine) return;
      if (a.ok) cache.set(q, a.stickers);
      setAnswer(a);
      setLoading(false);
    }, q && !hit ? 260 : 0);
    return () => clearTimeout(t);
  }, [query, get]);

  const stickers = answer?.ok ? answer.stickers : [];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <label className="mx-3 mb-2 flex h-10 shrink-0 items-center gap-2 rounded-xl bg-surface px-3 text-faint focus-within:ring-1 focus-within:ring-white/20">
        <Search size={15} aria-hidden />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search GIPHY stickers"
          aria-label="Search GIPHY stickers"
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-faint"
        />
        {query && (
          <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="text-faint hover:text-muted">
            <X size={14} aria-hidden />
          </button>
        )}
      </label>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-2">
        {answer && !answer.ok ? (
          <p className="px-2 pt-6 text-center text-xs text-muted">
            {answer.reason === "no-key" ? "GIPHY stickers aren't set up yet." : "GIPHY isn't answering. Try again in a moment."}
          </p>
        ) : loading && stickers.length === 0 ? (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {Array.from({ length: 9 }, (_, i) => (
              <span key={i} className="aspect-square animate-pulse rounded-[14px] bg-white/[0.025]" />
            ))}
          </div>
        ) : stickers.length === 0 ? (
          <p className="px-2 pt-6 text-center text-xs text-faint">No stickers found. Try another word.</p>
        ) : (
          <div
            className="grid grid-cols-3 gap-2 transition-opacity sm:grid-cols-4"
            style={{ opacity: loading ? 0.45 : 1 }}
            data-giphy-grid
          >
            {stickers.map((s) => {
              const size = s.sentWidth && s.sentHeight ? { w: s.sentWidth, h: s.sentHeight } : null;
              return (
                <GiphyTile
                  key={s.id}
                  sticker={s}
                  onTap={() => onPick(s.gifUrl, size)}
                  onHold={onHold ? (el) => onHold(s.gifUrl, size, el) : undefined}
                />
              );
            })}
          </div>
        )}
      </div>

      <p className="shrink-0 px-3 pb-2 text-right text-[9px] font-bold uppercase tracking-widest text-faint/60">Powered by GIPHY</p>
    </div>
  );
}

function GiphyTile({ sticker, onTap, onHold }: { sticker: GiphyResult; onTap: () => void; onHold?: (el: HTMLElement) => void }) {
  const press = useHold(onHold ?? (() => onTap()), onTap);
  const handlers = onHold ? press : { onClick: onTap };
  return (
    <button
      type="button"
      aria-label={sticker.title ? `Send sticker: ${sticker.title}` : "Send sticker"}
      aria-haspopup={onHold ? "menu" : undefined}
      {...handlers}
      className="flex aspect-square select-none items-center justify-center rounded-[14px] p-1 transition [-webkit-touch-callout:none] hover:bg-white/[0.04] active:scale-95"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- GIPHY's own CDN file; next/image would re-host it and spend our quota */}
      <img src={sticker.previewUrl} alt="" loading="lazy" decoding="async" draggable={false} className="max-h-full max-w-full object-contain" />
    </button>
  );
}
