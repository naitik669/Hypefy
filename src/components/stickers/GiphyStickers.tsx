"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { Search, X } from "lucide-react";
import type { GiphyResult } from "@/lib/giphy";
import { useHold } from "@/components/stickers/use-hold";

/** What one page of a search answered: results, or why there are none. */
export type GiphyAnswer =
  | { ok: true; stickers: GiphyResult[]; next: number | null }
  | { ok: false; reason: "no-key" | "failed" };

/** One page of GIPHY's stickers through our own /api/gifs. "" is trending. */
export async function fetchGiphyStickers(query: string, get: typeof fetch = fetch, offset = 0): Promise<GiphyAnswer> {
  const q = query.trim();
  const url = `/api/gifs?type=stickers${q ? `&q=${encodeURIComponent(q)}` : ""}${offset > 0 ? `&offset=${offset}` : ""}`;
  try {
    const res = await get(url);
    if (res.status === 503) return { ok: false, reason: "no-key" };
    // Said, not shown as "nothing found": a dead service is not an empty search.
    if (!res.ok) return { ok: false, reason: "failed" };
    const json = (await res.json()) as { gifs?: GiphyResult[]; next?: unknown };
    const next = typeof json.next === "number" && json.next > offset ? json.next : null;
    return { ok: true, stickers: json.gifs ?? [], next };
  } catch {
    return { ok: false, reason: "failed" };
  }
}

/** Two pages can repeat a sticker (GIPHY's lists move): each shows once. */
export function appendPage(have: GiphyResult[], page: GiphyResult[]): GiphyResult[] {
  const seen = new Set(have.map((s) => s.id));
  return [...have, ...page.filter((s) => !seen.has(s.id) && seen.add(s.id))];
}

type Loaded = { stickers: GiphyResult[]; next: number | null };
const cache = new Map<string, Loaded>();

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
  scrollRoot,
  get = fetch,
}: {
  onPick: (url: string, size: { w: number; h: number } | null) => void;
  /** Hold a sticker: the drawer keeps it and opens its menu. */
  onHold?: (url: string, size: { w: number; h: number } | null, el: HTMLElement) => void;
  /**
   * The drawer's one scroll, when the shelf is its last section (13 Dec,
   * design A): the shelf then has no scroll of its own, and the next page
   * is asked for as that scroll nears its end. Without it the shelf
   * scrolls by itself.
   */
  scrollRoot?: RefObject<HTMLElement | null>;
  get?: typeof fetch;
}) {
  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState<GiphyAnswer | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState<"idle" | "loading" | "failed">("idle");
  const gen = useRef(0);

  useEffect(() => {
    const q = query.trim();
    const mine = ++gen.current;
    const hit = cache.get(q);
    // A typed word is one search, not one per letter; a search already made
    // this session answers at once, from memory, with every page it loaded.
    const t = setTimeout(async () => {
      if (!hit) setLoading(true);
      setMore("idle");
      const a: GiphyAnswer = hit ? { ok: true, ...hit } : await fetchGiphyStickers(q, get);
      if (gen.current !== mine) return;
      if (a.ok) cache.set(q, { stickers: a.stickers, next: a.next });
      setAnswer(a);
      setLoading(false);
    }, q && !hit ? 260 : 0);
    return () => clearTimeout(t);
  }, [query, get]);

  const stickers = answer?.ok ? answer.stickers : [];
  const next = answer?.ok ? answer.next : null;

  /** The next page, once, appended; the search it belongs to must still be the one shown. */
  async function loadMore() {
    if (!answer?.ok || next === null || more === "loading" || loading) return;
    const q = query.trim();
    const mine = gen.current;
    setMore("loading");
    const page = await fetchGiphyStickers(q, get, next);
    if (gen.current !== mine) return;
    if (!page.ok) return setMore("failed");
    const loaded = { stickers: appendPage(answer.stickers, page.stickers), next: page.next };
    cache.set(q, loaded);
    setAnswer({ ok: true, ...loaded });
    setMore("idle");
  }

  /** Near the foot of the grid (two rows' worth), ask for the next page. */
  function nearEnd(el: HTMLElement) {
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 240) void loadMore();
  }
  const nearEndRef = useRef(nearEnd);
  useEffect(() => { nearEndRef.current = nearEnd; });
  useEffect(() => {
    const el = scrollRoot?.current;
    if (!el) return;
    const on = () => nearEndRef.current(el);
    el.addEventListener("scroll", on, { passive: true });
    return () => el.removeEventListener("scroll", on);
  }, [scrollRoot]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <label className={`${scrollRoot ? "" : "mx-3 "}mb-2 flex h-10 shrink-0 items-center gap-2 rounded-xl bg-surface px-3 text-faint focus-within:ring-1 focus-within:ring-white/20`}>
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

      <div
        className={scrollRoot ? "pb-1" : "min-h-0 flex-1 overflow-y-auto px-3 pb-2"}
        onScroll={scrollRoot ? undefined : (e) => nearEnd(e.currentTarget)}
        data-giphy-scroll={scrollRoot ? undefined : ""}
      >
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
        {more === "loading" && <p className="py-3 text-center text-[11px] text-faint">Loading more…</p>}
        {more === "failed" && (
          <button type="button" onClick={() => void loadMore()} className="block w-full py-3 text-center text-[11px] font-bold text-muted hover:text-foreground">
            Couldn&apos;t load more. Try again
          </button>
        )}
      </div>

      <p className={`shrink-0 ${scrollRoot ? "px-1" : "px-3"} pb-2 text-right text-[9px] font-bold uppercase tracking-widest text-faint/60`}>Powered by GIPHY</p>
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
