"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Clock, MoreHorizontal, Plus, Star, Sticker as StickerIcon, User } from "lucide-react";
import { unkeptGiphyUrl, type Sticker } from "@hypefy/core/stickers";
import {
  FIRST_SHELF,
  GIPHY_SHELF_LABEL,
  SHELF_LABEL,
  activeSection,
  drawerSections,
  emptyShelfText,
  railItems,
  sameShelf,
  settleShelf,
  shelfKey,
  type FixedShelf,
  type RailItem,
  type Shelf,
} from "@hypefy/core/sticker-rail";
import { checkPackName, packByline, packCover, type StickerPack } from "@hypefy/core/sticker-packs";
import { createClient } from "@/lib/supabase/client";
import {
  listFavouriteStickers,
  listMyStickers,
  keepGiphySticker,
  listRecentStickers,
  setStickerFavourite,
} from "@/lib/sticker-store";
import {
  addToPack,
  deletePack,
  listMyPacks,
  markPackSeen,
  removeFromPack,
  renamePack,
  unsavePack,
} from "@/lib/sticker-pack-store";
import { GifPicker } from "@/components/messages/GifPicker";
import { GiphyStickers } from "@/components/stickers/GiphyStickers";
import { StickerImage } from "@/components/stickers/StickerImage";
import { PackMaker } from "@/components/stickers/PackMaker";
import { PackShareSheet } from "@/components/stickers/PackShareSheet";
import { PackFinder } from "@/components/stickers/PackFinder";
import { ReportSheet } from "@/components/ui/ReportSheet";
import { openStickerStudio } from "@/lib/cutout/studio-href";
import { useHold } from "@/components/stickers/use-hold";

type Tab = "stickers" | "gifs";

/** The selected rail button: light grey behind it, never lime (Naitik, 27 Nov). */
export const RAIL_ON = "bg-white/[0.10] text-[#e4e4e4]";

const SHELF_ICON: Record<FixedShelf, typeof Clock> = { recent: Clock, favourites: Star, yours: User };

type Menu =
  | { kind: "sticker"; sticker: Sticker; inPack: StickerPack | null; x: number; y: number; choosePack?: boolean }
  | { kind: "pack"; pack: StickerPack; x: number; y: number };

type Dialog = { kind: "rename"; pack: StickerPack } | { kind: "delete"; pack: StickerPack } | null;

/**
 * The Stickers & GIFs drawer (D1 C + D6 C, with the rail from "Packs & the
 * drawer rail", 27 Nov).
 *
 * One button in the composer opens it, always on Stickers · Recent; GIFs
 * are its second tab rather than a second button. The groups are a rail:
 * down the left on desktop, and on the phone a row of icons with no words
 * in the place the chips used to be — Naitik's screenshot, 27 Nov. The rail
 * is sticker groups only, so it is not drawn on the GIFs tab.
 *
 * Rail order: Recent, Favourites, Yours, a cover per pack, then the dashed
 * plus that starts a new pack. A pack someone else made, newly added, has a
 * lime dot until it is opened.
 *
 * The first tile is Create, dark grey with a plus — not lime (Naitik, 27
 * Nov). In your own pack it is Add instead, and someone else's pack has
 * neither: you can't change a pack that isn't yours.
 *
 * Holding a tile (or right-clicking it) opens its menu: favourites, adding
 * it to one of your packs, and — in your own pack — moving it or taking it
 * out. Taking a sticker out of a pack never deletes it. *
 * GIPHY stickers (13 Dec 2026) are a shelf straight after Yours: a live
 * search of GIPHY's animated cut-outs, sent into the chat and drawn as a
 * sticker. Shown only when the caller can send one (onGiphySticker).
 *
 * Parity: the Expo app has no sticker drawer at all yet, so neither the
 * shelf nor GIPHY stickers in a thread exist there; an Expo thread names a
 * GIPHY sticker by the kind it travels as ("gif"), as it does every GIF,
 * because it draws no media yet. Web first, by Naitik's 26 Nov
 * call to make the web app good first; this is the gap to close when the
 * phone app's stickers are built.
 */
export function StickerDrawer({
  currentUserId,
  conversationId,
  startTab = "stickers",
  onSticker,
  onGif,
  onGiphySticker,
}: {
  currentUserId: string;
  /** Where Create's finished sticker is sent. */
  conversationId: string;
  /** Open on this tab. The sticker button leaves it out and gets Stickers. */
  startTab?: Tab;
  /** Send this sticker. */
  onSticker: (s: Sticker) => void;
  /** Send this GIF. */
  onGif: (url: string, size: { w: number; h: number } | null) => void;
  /** Send this GIPHY sticker. Without it the rail has no GIPHY shelf. */
  onGiphySticker?: (url: string, size: { w: number; h: number } | null) => void;
}) {
  const supabase = createClient();
  const [tab, setTab] = useState<Tab>(startTab);
  // The rail's lit button: the section scrolled to, or the one just tapped.
  const [active, setActive] = useState<Shelf>(FIRST_SHELF);
  const [mine, setMine] = useState<Sticker[] | null>(null);
  const [recent, setRecent] = useState<Sticker[] | null>(null);
  const [favourites, setFavourites] = useState<Sticker[] | null>(null);
  const [packs, setPacks] = useState<StickerPack[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [holdError, setHoldError] = useState<string | null>(null);
  const [maker, setMaker] = useState<{ addTo?: StickerPack } | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [sharing, setSharing] = useState<StickerPack | null>(null);
  const [finder, setFinder] = useState<{ scan: boolean } | null>(null);
  const [reporting, setReporting] = useState<StickerPack | null>(null);
  const [jumpTo, setJumpTo] = useState<Shelf | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // While a tap's scroll is still travelling, the sections it passes do not
  // light the rail: the tapped one stays lit.
  const quietUntil = useRef(0);

  const load = useCallback(async () => {
    const [a, b, c, d] = await Promise.all([
      listMyStickers(supabase, currentUserId),
      listRecentStickers(supabase, currentUserId),
      listFavouriteStickers(supabase),
      listMyPacks(supabase),
    ]);
    // Said, not swallowed: an empty grid would read as "you have none".
    const bad = [a, b, c, d].find((r) => !r.ok);
    if (bad && !bad.ok) {
      setFailed(bad.error);
      return;
    }
    setFailed(null);
    if (a.ok) setMine(a.value);
    if (b.ok) setRecent(b.value);
    if (c.ok) setFavourites(c.value);
    if (d.ok) setPacks(d.value);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the client is recreated each render; the user is what matters
  }, [currentUserId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async fetch; state is set after the reads answer
    void load();
  }, [load]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menu]);

  const allPacks = useMemo(() => packs ?? [], [packs]);
  const giphy = !!onGiphySticker;
  const sections = drawerSections(allPacks.map((p) => ({ id: p.id, name: p.name })), giphy);
  const current = settleShelf(active, allPacks);
  const ownPacks = allPacks.filter((p) => p.mine);
  const items = railItems(allPacks.map((p) => ({ id: p.id, name: p.name })), true, giphy);
  const isFavourite = (id: string) => !!favourites?.some((f) => f.id === id);

  /** A pack newly in view is no longer new: say so once, to the server. */
  const seen = useCallback((s: Shelf) => {
    if (s.kind !== "pack") return;
    const p = allPacks.find((x) => x.id === s.packId);
    if (!p?.fresh) return;
    void markPackSeen(supabase, p.id);
    setPacks((prev) => (prev ?? []).map((x) => (x.id === p.id ? { ...x, fresh: false } : x)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the client is recreated each render
  }, [allPacks]);

  /**
   * Tap on the rail: light it, and scroll its section to the top. A pack
   * jumped to because it was just added keeps its new-dot (`mark` false):
   * the dot is how you find it on the rail afterwards (Packs board 4).
   */
  function pick(s: Shelf, mark = true) {
    setActive(s);
    setMenu(null);
    setHoldError(null);
    if (mark) seen(s);
    const box = scrollRef.current;
    const el = box?.querySelector<HTMLElement>(`[data-section="${shelfKey(s)}"]`);
    if (!box || !el) return;
    quietUntil.current = Date.now() + 700;
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof box.scrollTo === "function") box.scrollTo({ top: el.offsetTop, behavior: reduce ? "auto" : "smooth" });
    else box.scrollTop = el.offsetTop;
  }

  // A pack just made or added: once it is drawn, go to it.
  useEffect(() => {
    if (!jumpTo) return;
    if (jumpTo.kind === "pack" && !allPacks.some((p) => p.id === jumpTo.packId)) return;
    const s = jumpTo;
    setJumpTo(null);
    pick(s, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pick reads the latest render
  }, [jumpTo, allPacks]);

  /** Scrolling: the rail follows the section at the top. */
  function onScroll() {
    const box = scrollRef.current;
    if (!box || Date.now() < quietUntil.current) return;
    const tops = sections.flatMap((shelf) => {
      const el = box.querySelector<HTMLElement>(`[data-section="${shelfKey(shelf)}"]`);
      return el ? [{ shelf, top: el.offsetTop }] : [];
    });
    const atEnd = box.scrollHeight > box.clientHeight && box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
    // 24px of slack: a section counts once its name is at the top, even if
    // the divider margin above it is still a few pixels below the edge.
    const next = activeSection(tops, box.scrollTop, atEnd, 24);
    if (sameShelf(next, current)) return;
    setActive(next);
    seen(next);
  }

  /** Put the server's answer for one pack in place, or add it to the end. */
  function placePack(p: StickerPack) {
    setPacks((prev) => {
      const list = prev ?? [];
      return list.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? p : x)) : [...list, p];
    });
  }
  function dropPack(id: string) {
    setPacks((prev) => (prev ?? []).filter((x) => x.id !== id));
    setActive(FIRST_SHELF);
  }

  function at(target: HTMLElement) {
    const box = boxRef.current?.getBoundingClientRect();
    const r = target.getBoundingClientRect();
    if (!box) return { x: 8, y: 8 };
    // Under the thing, kept inside the drawer.
    return {
      x: Math.min(Math.max(8, r.left - box.left), Math.max(8, box.width - 228)),
      y: Math.min(r.bottom - box.top + 6, Math.max(8, box.height - 200)),
    };
  }

  /** Hold a GIPHY sticker: keep it (0238), then its menu is any sticker's. */
  async function holdGiphy(url: string, size: { w: number; h: number } | null, target: HTMLElement) {
    setHoldError(null);
    const kept = await keepGiphySticker(supabase, url, size);
    if (!kept.ok) return setHoldError(kept.error);
    openMenu(kept.value, target, null);
  }

  /**
   * A tile is sent and held as what it is: a GIPHY sticker you sent but
   * never kept goes back as a GIPHY sticker, and is kept before its menu
   * opens (it has no row to favourite yet).
   */
  function sendTile(s: Sticker) {
    const url = unkeptGiphyUrl(s);
    if (url && onGiphySticker) onGiphySticker(url, { w: s.width, h: s.height });
    else if (!url) onSticker(s);
  }
  function holdTile(s: Sticker, target: HTMLElement, inPack: StickerPack | null) {
    const url = unkeptGiphyUrl(s);
    if (url) void holdGiphy(url, { w: s.width, h: s.height }, target);
    else openMenu(s, target, inPack);
  }

  /** `inPack`: the pack section it was held in, which decides Move and Take out. */
  function openMenu(sticker: Sticker, target: HTMLElement, inPack: StickerPack | null) {
    setMenuError(null);
    setMenu({ kind: "sticker", sticker, inPack, ...at(target) });
  }

  async function toggleFavourite(s: Sticker) {
    const want = !isFavourite(s.id);
    const res = await setStickerFavourite(supabase, s.id, want);
    if (!res.ok) return setMenuError(res.error);
    setFavourites((prev) => {
      const rest = (prev ?? []).filter((f) => f.id !== s.id);
      return res.value ? [s, ...rest] : rest;
    });
    setMenu(null);
  }

  async function putIn(target: StickerPack, s: Sticker, from: StickerPack | null) {
    const res = await addToPack(supabase, target.id, [s.id]);
    if (!res.ok) return setMenuError(res.error);
    placePack(res.value);
    // "Move": out of the pack it was held in, once it is safely in the other.
    if (from?.mine && from.id !== target.id) {
      const out = await removeFromPack(supabase, from.id, s.id);
      if (!out.ok) return setMenuError(`It's in ${target.name} now, but ${out.error}`);
      placePack(out.value);
    }
    setMenu(null);
  }

  async function takeOut(s: Sticker, from: StickerPack) {
    const res = await removeFromPack(supabase, from.id, s.id);
    if (!res.ok) return setMenuError(res.error);
    placePack(res.value);
    setMenu(null);
  }

  async function removePack(p: StickerPack) {
    const res = await unsavePack(supabase, p.id);
    if (!res.ok) return setMenuError(res.error);
    setMenu(null);
    dropPack(p.id);
  }

  const rail = (vertical: boolean) => (
    <Rail
      items={items}
      shelf={current}
      packs={allPacks}
      vertical={vertical}
      onPick={pick}
      onNew={() => { setMenu(null); setMaker({}); }}
    />
  );

  const skeleton = Array.from({ length: 3 }, (_, i) => (
    <span key={i} className="aspect-square animate-pulse rounded-[14px] bg-white/[0.025]" />
  ));

  /** One section of the scroll: its name, then its grid, then the divider above the next. */
  function section(s: Shelf, first: boolean) {
    const key = shelfKey(s);
    const edge = first ? "" : "mt-3 border-t border-white/[0.08]";
    if (s.kind === "giphy") {
      if (!onGiphySticker) return null;
      return (
        <section key={key} data-section={key} aria-label={GIPHY_SHELF_LABEL} className={edge}>
          <p className="px-1 pb-2 pt-3.5 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">{GIPHY_SHELF_LABEL}</p>
          <GiphyStickers scrollRoot={scrollRef} onPick={onGiphySticker} onHold={(url, size, el) => void holdGiphy(url, size, el)} />
        </section>
      );
    }
    const pack = s.kind === "pack" ? allPacks.find((p) => p.id === s.packId) ?? null : null;
    if (s.kind === "pack" && !pack) return null;
    const list = s.kind === "recent" ? recent : s.kind === "favourites" ? favourites : s.kind === "yours" ? mine : packs === null ? null : pack?.stickers ?? [];
    return (
      <section key={key} data-section={key} aria-label={pack ? pack.name : SHELF_LABEL[s.kind as FixedShelf]} className={edge}>
        {pack ? (
          <div className="flex items-center gap-2.5 px-1 pb-2.5 pt-3" data-pack-header>
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <b className="truncate text-[14.5px] font-extrabold">{pack.name}</b>
              <span className="text-[11.5px] font-semibold text-muted">{packByline(pack)}</span>
            </span>
            <button
              type="button"
              aria-label="Pack options"
              aria-haspopup="menu"
              onClick={(e) => { setMenuError(null); setMenu({ kind: "pack", pack, ...at(e.currentTarget) }); }}
              className="flex h-[34px] w-[34px] items-center justify-center rounded-xl bg-surface text-muted hover:text-foreground"
            >
              <MoreHorizontal size={17} />
            </button>
          </div>
        ) : (
          <p className="px-1 pb-2 pt-3.5 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
            {SHELF_LABEL[s.kind as FixedShelf]}
            {list && list.length > 0 ? ` · ${list.length}` : ""}
          </p>
        )}
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5 lg:grid-cols-6">
          {s.kind === "recent" && (
            /* Create: always first — once, at the top of the scroll. */
            <LeadTile label="Create" aria="Create a sticker" onClick={() => openStickerStudio(conversationId)} />
          )}
          {pack?.mine && (
            /* Add: your own pack only. The same picker, minus what is in it. */
            <LeadTile label="Add" aria="Add stickers to this pack" onClick={() => setMaker({ addTo: pack })} />
          )}
          {list === null
            ? skeleton
            : list.map((st) => (
                <StickerTile key={st.id} sticker={st} onSend={() => sendTile(st)} onHold={(el) => holdTile(st, el, pack)} />
              ))}
        </div>
        {list !== null && list.length === 0 && (
          <p className="px-2 pt-3 text-center text-xs text-faint">{emptyShelfText(s)}</p>
        )}
      </section>
    );
  }

  return (
    <div
      ref={boxRef}
      className="relative flex h-[380px] overflow-hidden rounded-2xl border border-border bg-elevated shadow-2xl"
    >
      {/* Desktop: the rail down the left. */}
      {tab === "stickers" && <div className="hidden sm:flex">{rail(true)}</div>}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Stickers | GIFs */}
        <div role="tablist" aria-label="Stickers and GIFs" className="mx-3 mt-3 flex shrink-0 gap-0.5 rounded-[14px] bg-surface p-[3px] sm:w-[240px]">
          {(["stickers", "gifs"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => { setTab(t); setMenu(null); }}
              className={`h-[30px] flex-1 rounded-[11px] text-xs font-semibold transition ${
                tab === t ? "bg-elevated text-foreground shadow-[0_1px_0_rgba(255,255,255,0.06),0_2px_6px_rgba(0,0,0,0.35)]" : "text-muted hover:text-foreground"
              }`}
            >
              {t === "stickers" ? "Stickers" : "GIFs"}
            </button>
          ))}
        </div>

        {tab === "gifs" ? (
          <div className="min-h-0 flex-1 pt-2">
            <GifPicker embedded onSelect={onGif} />
          </div>
        ) : (
          <>
            {/* Phone: the same icons, in a row where the chips were. */}
            <div className="sm:hidden">{rail(false)}</div>

            {holdError && <p role="alert" className="px-4 pb-1 pt-2 text-[11.5px] text-danger">{holdError}</p>}

            {/* One scroll through every section (design A, 13 Dec). `relative` so each section's offsetTop is measured from here. */}
            <div ref={scrollRef} onScroll={onScroll} data-sticker-scroll className="thin-scrollbar relative min-h-0 flex-1 overflow-y-auto px-3 pb-3">
              {failed ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                  <p className="text-sm text-muted">Couldn&apos;t load your stickers.</p>
                  <button type="button" onClick={() => void load()} className="text-xs font-bold text-accent">
                    Try again
                  </button>
                </div>
              ) : (
                sections.map((s, i) => section(s, i === 0))
              )}
            </div>
          </>
        )}
      </div>

      {menu && (
        <>
          <button type="button" aria-label="Close menu" className="absolute inset-0 z-10 cursor-default" onClick={() => setMenu(null)} />
          <div
            role="menu"
            className="absolute z-20 max-h-[260px] w-[220px] overflow-y-auto rounded-2xl bg-surface p-1 shadow-xl ring-1 ring-border"
            style={{ left: menu.x, top: menu.y }}
          >
            {menu.kind === "sticker" && !menu.choosePack && (
              <>
                <MenuItem onClick={() => void toggleFavourite(menu.sticker)}>
                  {isFavourite(menu.sticker.id) ? "Remove from favourites" : "Add to favourites"}
                </MenuItem>
                {ownPacks.some((p) => p.id !== menu.inPack?.id) && (
                  <MenuItem onClick={() => setMenu({ ...menu, choosePack: true })}>
                    {menu.inPack?.mine ? "Move to another pack" : "Add to a pack"}
                  </MenuItem>
                )}
                {menu.inPack?.mine && (
                  <MenuItem danger onClick={() => void takeOut(menu.sticker, menu.inPack!)}>Take out of this pack</MenuItem>
                )}
              </>
            )}
            {menu.kind === "sticker" && menu.choosePack &&
              ownPacks
                .filter((p) => p.id !== menu.inPack?.id)
                .map((p) => (
                  <MenuItem key={p.id} onClick={() => void putIn(p, menu.sticker, menu.inPack)}>
                    {p.name}
                  </MenuItem>
                ))}
            {menu.kind === "pack" && (menu.pack.mine || menu.pack.audience === "link") && (
              <MenuItem onClick={() => { setMenu(null); setSharing(menu.pack); }}>Share</MenuItem>
            )}
            {menu.kind === "pack" && (menu.pack.mine ? (
              <>
                <MenuItem onClick={() => { setMenu(null); setDialog({ kind: "rename", pack: menu.pack }); }}>Rename</MenuItem>
                <MenuItem danger onClick={() => { setMenu(null); setDialog({ kind: "delete", pack: menu.pack }); }}>Delete pack</MenuItem>
              </>
            ) : (
              <>
                <MenuItem danger onClick={() => void removePack(menu.pack)}>Remove pack</MenuItem>
                <MenuItem danger onClick={() => { setMenu(null); setReporting(menu.pack); }}>Report pack</MenuItem>
              </>
            ))}
            {menuError && <p role="alert" className="px-3 pb-2 text-[11.5px] text-danger">{menuError}</p>}
          </div>
        </>
      )}


      {dialog && (
        <PackDialog
          dialog={dialog}
          onCancel={() => setDialog(null)}
          onRename={async (name) => {
            const res = await renamePack(supabase, dialog.pack.id, name);
            if (!res.ok) return res.error;
            placePack(res.value);
            setDialog(null);
            return null;
          }}
          onDelete={async () => {
            const res = await deletePack(supabase, dialog.pack.id);
            if (!res.ok) return res.error;
            dropPack(dialog.pack.id);
            setDialog(null);
            return null;
          }}
        />
      )}

      {maker && (
        <PackMaker
          currentUserId={currentUserId}
          yours={mine ?? []}
          favourites={favourites ?? []}
          packs={allPacks}
          addTo={maker.addTo}
          onMade={(p) => { placePack(p); setJumpTo({ kind: "pack", packId: p.id }); }}
          onShare={(p) => { setMaker(null); setSharing(p); }}
          onHaveCode={() => { setMaker(null); setFinder({ scan: false }); }}
          onClose={() => setMaker(null)}
        />
      )}

      {sharing && (
        <PackShareSheet
          pack={sharing}
          currentUserId={currentUserId}
          onScan={() => { setSharing(null); setFinder({ scan: true }); }}
          onClose={() => setSharing(null)}
        />
      )}

      {finder && (
        <PackFinder
          currentUserId={currentUserId}
          rail={allPacks}
          startScanning={finder.scan}
          onAdded={(p) => { placePack(p); setJumpTo({ kind: "pack", packId: p.id }); }}
          onClose={() => setFinder(null)}
        />
      )}

      {reporting && (
        <ReportSheet
          open
          onClose={() => setReporting(null)}
          targetType="sticker_pack"
          targetId={reporting.id}
          currentUserId={currentUserId}
        />
      )}
    </div>
  );
}

function MenuItem({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-semibold hover:bg-white/5 ${danger ? "text-danger" : "text-foreground"}`}
    >
      {children}
    </button>
  );
}

/** Rename and delete, inside the drawer. Each answers with an error to show, or null. */
function PackDialog({
  dialog,
  onCancel,
  onRename,
  onDelete,
}: {
  dialog: NonNullable<Dialog>;
  onCancel: () => void;
  onRename: (name: string) => Promise<string | null>;
  onDelete: () => Promise<string | null>;
}) {
  const [name, setName] = useState(dialog.pack.name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function go() {
    setError(null);
    let err: string | null;
    if (dialog.kind === "rename") {
      const n = checkPackName(name);
      if (!n.ok) return setError(n.error);
      setBusy(true);
      err = await onRename(n.name);
    } else {
      setBusy(true);
      err = await onDelete();
    }
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/55 p-4">
      <div role="dialog" aria-modal="true" aria-label={dialog.kind === "rename" ? "Rename pack" : "Delete pack"} className="w-full max-w-[320px] rounded-2xl bg-surface p-4 ring-1 ring-border">
        {dialog.kind === "rename" ? (
          <>
            <label htmlFor="pack-rename" className="text-[13px] font-extrabold">Rename pack</label>
            <input
              id="pack-rename"
              value={name}
              maxLength={40}
              autoFocus
              onChange={(e) => setName(e.target.value)}
              className="mt-2.5 h-11 w-full rounded-xl border border-border bg-background px-3 text-[14px] text-foreground outline-none focus:border-white/25"
            />
          </>
        ) : (
          <>
            <p className="text-[13px] font-extrabold">Delete {dialog.pack.name}?</p>
            <p className="mt-1.5 text-[12px] leading-snug text-muted">It leaves everyone&apos;s drawer, including people who added it. The stickers in it stay.</p>
          </>
        )}
        {error && <p role="alert" className="mt-2 text-[12px] text-danger">{error}</p>}
        <div className="mt-3.5 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="h-9 rounded-xl px-3.5 text-[13px] font-bold text-muted hover:text-foreground">Cancel</button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void go()}
            className={`h-9 rounded-xl px-3.5 text-[13px] font-extrabold disabled:opacity-40 ${dialog.kind === "delete" ? "bg-danger text-white" : "bg-foreground text-background"}`}
          >
            {dialog.kind === "rename" ? "Save" : "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The tile before the stickers: Create at the top of the scroll, Add in your
 * own pack. One look for both — dark grey with a plus in a round chip, never
 * lime (Create, 27 Nov; Add made to match it, Naitik 13 Dec: "the add option
 * in pack should be like as we add stickers, grey and icon").
 */
function LeadTile({ label, aria, onClick }: { label: string; aria: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={aria}
      className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-[14px] border border-[#2f2f2f] bg-[#242424] text-[11.5px] font-extrabold text-[#d8d8d8] transition hover:bg-[#2a2a2a] active:scale-95"
    >
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#333] text-[#eaeaea]">
        <Plus size={16} />
      </span>
      {label}
    </button>
  );
}

/** One sticker in the grid: tap sends it, hold or right-click opens its menu. */
function StickerTile({ sticker, onSend, onHold }: { sticker: Sticker; onSend: () => void; onHold: (el: HTMLElement) => void }) {
  const press = useHold(onHold, onSend);
  return (
    <button
      type="button"
      aria-label="Send sticker"
      aria-haspopup="menu"
      {...press}
      className="flex aspect-square select-none items-center justify-center rounded-[14px] bg-white/[0.03] p-1.5 transition [-webkit-touch-callout:none] hover:bg-white/[0.06] active:scale-95"
    >
      <StickerImage sticker={sticker} box={{ width: 72, height: 72 }} />
    </button>
  );
}

/**
 * The rail. Vertical: a 62px column with 42px buttons. Horizontal: 40px
 * buttons in a row. The selected one sits on light grey — not lime
 * (Naitik, 27 Nov, overriding the drawn lime square). Lime is left for the
 * new-pack dot only.
 */
function Rail({
  items,
  shelf,
  packs,
  vertical,
  onPick,
  onNew,
}: {
  items: RailItem[];
  shelf: Shelf;
  packs: readonly StickerPack[];
  vertical: boolean;
  onPick: (s: Shelf) => void;
  onNew: () => void;
}) {
  const size = vertical ? "h-[42px] w-[42px]" : "h-10 w-10";
  const img = vertical ? 30 : 28;
  return (
    <nav
      aria-label="Sticker groups"
      className={
        vertical
          ? "no-scrollbar flex h-full w-[62px] shrink-0 flex-col items-center gap-[7px] overflow-y-auto border-r border-border py-3"
          : "no-scrollbar flex shrink-0 items-center gap-[7px] overflow-x-auto px-3.5 pb-2.5 pt-3"
      }
    >
      {items.map((it, i) => {
        if (it.kind === "sep") {
          return <span key={`sep-${i}`} aria-hidden className={vertical ? "my-[3px] h-px w-[26px] shrink-0 bg-white/10" : "mx-0.5 h-6 w-px shrink-0 bg-white/10"} />;
        }
        if (it.kind === "new") {
          return (
            <button
              key="new"
              type="button"
              aria-label={it.label}
              title={it.label}
              onClick={onNew}
              className={`flex ${size} shrink-0 items-center justify-center rounded-[13px] border-[1.5px] border-dashed border-[#3a3a3a] text-[#8a8a8a] transition hover:text-foreground`}
            >
              <Plus size={18} strokeWidth={2.2} aria-hidden />
            </button>
          );
        }
        const target: Shelf =
          it.kind === "shelf" ? { kind: it.shelf } : it.kind === "giphy" ? { kind: "giphy" } : { kind: "pack", packId: it.packId };
        const on = sameShelf(shelf, target);
        const p = it.kind === "pack" ? packs.find((x) => x.id === it.packId) : undefined;
        const front = p ? packCover(p.stickers, p.coverStickerId, 1)[0] : undefined;
        const Icon = it.kind === "shelf" ? SHELF_ICON[it.shelf] : it.kind === "giphy" ? StickerIcon : null;
        return (
          <button
            key={it.kind === "shelf" ? it.shelf : it.kind === "giphy" ? "giphy" : it.packId}
            type="button"
            aria-label={it.label}
            aria-pressed={on}
            title={it.label}
            onClick={() => onPick(target)}
            className={`relative flex ${size} shrink-0 items-center justify-center rounded-[13px] transition ${
              on ? RAIL_ON : `${p ? "bg-[#1a1a1a]" : vertical ? "" : "bg-surface"} text-muted hover:text-foreground`
            }`}
          >
            {Icon ? (
              <Icon size={18} strokeWidth={2.2} aria-hidden />
            ) : front ? (
              <StickerImage sticker={front} box={{ width: img, height: img }} />
            ) : (
              <span aria-hidden className="text-[13px] font-extrabold">{it.label.slice(0, 1)}</span>
            )}
            {p?.fresh && <span data-fresh aria-label="New" className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#a3e635] ring-2 ring-elevated" />}
          </button>
        );
      })}
    </nav>
  );
}
