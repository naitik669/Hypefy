"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Loader2, Search, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/ToastProvider";
import { MarketItemPreview, type Me } from "@/components/billing/MarketItemPreview";
import { MarketPreviewSheet } from "@/components/billing/MarketPreviewSheet";
import {
  filterAndSort,
  isOwned,
  isWorn,
  blockedReason,
  itemAction,
  wornColumn,
  onShelf,
  searchItems,
  tileNote,
  WHERE,
  CATEGORY_PAGES,
  SHELVES,
  showcaseOf,
  type MarketItem,
  type Shelf,
  type Worn,
} from "@/lib/marketplace";
import { formatInr } from "@/lib/billing/plans";
import { buyItem } from "@/lib/billing/checkout";
import { useFeature } from "@/lib/use-feature";
import { useWideShots } from "@/lib/wide-shots";

/**
 * The one small button on a tile. A soft grey squircle, not lime (asked for
 * on 29 Dec: lime buttons down a whole page hurt the eyes), so the items
 * carry the colour. The ::after makes it a 44px target without making it a
 * 44px button.
 *
 * Two shades, the feed's own rule for Follow and Following: a thing to do
 * (its price, Get, Equip) is the lighter one, and a state you are already in
 * (Equipped) is the darker one, hollow with grey words.
 */
const BUTTON =
  "relative inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 text-[13px] font-bold transition active:scale-95 disabled:opacity-60 after:absolute after:-inset-1 after:content-['']";
const BUTTON_DO = `${BUTTON} border border-white/[0.06] bg-white/[0.13] text-foreground hover:bg-white/20`;
const BUTTON_DONE = `${BUTTON} border border-border bg-transparent text-muted hover:text-foreground`;
/** No box at all: not on sale yet, or the lesser of two side by side. */
const BUTTON_QUIET = `${BUTTON} text-muted hover:text-foreground`;

/**
 * One category of the Marketplace: everything in it as a grid.
 *
 * His pick "Quiet shelves" (29 Dec). Each tile is the item on you, and under
 * it the name with one button beside it: its price, Get, or Equip once it is
 * yours. The picture itself opens the preview, which is why there is no eye.
 *
 * Inside the Android app nothing can be bought (Play's rules), but everything
 * can still be previewed.
 */
export function MarketBrowse({
  items: all,
  browse = false,
  configured,
  isPremium,
  owned: initialOwned,
  me,
  userId,
  worn: initialWorn,
}: {
  /** Everything this screen may show, before search and the chips. */
  items: MarketItem[];
  /** The front page: a search box, the shelf chips, and the kinds below. */
  browse?: boolean;
  configured: boolean;
  isPremium: boolean;
  owned: string[];
  prices: Record<string, number>;
  me: Me;
  userId: string;
  worn: Worn;
}) {
  const router = useRouter();
  const toast = useToast();
  // The purchase rule, not a platform check: the stores require their own
  // billing for digital goods and Hypefy bills through Razorpay, so the
  // registry answers for every client at once.
  const native = useFeature("purchase").state === "unavailable";
  const [owned, setOwned] = useState(initialOwned);
  const [previewing, setPreviewing] = useState<MarketItem | null>(null);
  /** The item being paid for, so only its own button spins. */
  const [buying, setBuying] = useState<string | null>(null);
  /** What you have on. Changed here the moment you tap, put back if it fails. */
  const [worn, setWorn] = useState(initialWorn);

  /**
   * Put an item on, or take it off, right here.
   *
   * It used to send you to Your style to do it: claim a frame, leave the
   * Marketplace, find the frame again, tap it, save. One of each kind is worn
   * at a time, so putting on a second frame replaces the first.
   */
  async function wear(item: MarketItem, on: boolean) {
    const column = wornColumn(item);
    if (!column) return;
    const before = worn;
    setWorn({ ...worn, [column]: on ? item.id : null });
    const supabase = createClient();
    const patch: Partial<Worn> = {};
    patch[column] = on ? item.id : null;
    const { error } = await supabase.from("profiles").update(patch).eq("id", userId);
    if (error) {
      setWorn(before);
      toast(error.message.includes("Not unlocked") ? "That one isn't yours yet" : "Couldn't change that. Try again.", "error");
      return;
    }
    toast(on ? `${item.label} is equipped` : `${item.label} is off`, "success");
    router.refresh();
  }

  const [q, setQ] = useState("");
  const [shelf, setShelf] = useState<Shelf>("all");
  /**
   * The front page on a desktop (his pick MZ2, 15 Dec): across the width
   * (globals.css, [data-desktop-wide]), and before any search or chip it is
   * a shop window — one featured set on a wide banner, then a shelf per kind
   * with See all. A search or a chip turns it back into one grid, five
   * across. Phones and tablets keep the phone page. Web only, a
   * platform-forced difference: the Expo app has no desktop shape.
   */
  const wide = useWideShots() && browse;
  const shopWindow = wide && shelf === "all" && !q.trim();

  // Search and the chips narrow the same list; the order within it is the
  // curated one, so the most visual things still lead.
  const items = useMemo(() => {
    const picked = all.filter((i) => onShelf(i, shelf, owned, isPremium));
    return filterAndSort(searchItems(picked, q), "all", "featured");
  }, [all, shelf, q, owned, isPremium]);

  async function buy(item: MarketItem) {
    if (buying) return;
    setBuying(item.id);
    const result = await buyItem(item.id);
    setBuying(null);
    if (result.ok) {
      setOwned((o) => [...o, item.id]);
      toast(`${item.label} is yours`, "success");
      router.refresh();
    } else if (result.reason === "not_configured") {
      toast("Payments aren't open yet", "plain");
    } else if (result.reason === "failed") {
      toast(result.message ?? "Something went wrong", "error");
    }
  }

  /** The one button an item has, wherever it is drawn. */
  function button(item: MarketItem) {
    const mine = isOwned(item, owned, isPremium);
    const action = itemAction(item, { owned: mine, native, configured, worn: isWorn(item, worn) });
    switch (action.kind) {
      case "wear":
        return (
          <button type="button" onClick={() => void wear(item, true)} className={BUTTON_DO} aria-label={`Equip ${item.label}`}>
            <SameWidth word="Equip" />
          </button>
        );
      case "wearing":
        // On already. Tapping takes it off, and it says so to a screen reader.
        return (
          <button
            type="button"
            onClick={() => void wear(item, false)}
            aria-label={`${item.label} is equipped. Take it off`}
            className={BUTTON_DONE}
          >
            <SameWidth word="Equipped" />
          </button>
        );
      case "use":
        return (
          <Link href={action.href} className={BUTTON_DO}>
            Use
          </Link>
        );
      case "premium":
        return (
          <Link href={action.href} className={BUTTON_DO} aria-label={`Get ${item.label} with Premium`}>
            Get
          </Link>
        );
      case "buy":
        return (
          <button
            type="button"
            onClick={() => void buy(item)}
            disabled={buying === item.id}
            aria-label={`Buy ${item.label} for ${formatInr(action.pricePaise)}`}
            className={BUTTON_DO}
          >
            {buying === item.id ? <Loader2 size={15} className="animate-spin" /> : formatInr(action.pricePaise)}
          </button>
        );
      default:
        // Cannot be bought here. It still says what it costs, and says why
        // when asked, rather than being a dead button.
        return (
          <button type="button" onClick={() => toast(blockedReason(action.why), "plain")} className={`${BUTTON_QUIET} -mr-2`}>
            {item.pricePaise ? formatInr(item.pricePaise) : "Soon"}
          </button>
        );
    }
  }

  /** `roomy` is a desktop shelf of four: wider tiles, so a flatter picture. */
  function tile(item: MarketItem, roomy = false) {
    return (
      <li key={item.id} className="group flex min-w-0 flex-col gap-2.5">
        <button
          type="button"
          onClick={() => setPreviewing(item)}
          aria-label={`Preview ${item.label}`}
          className={`block w-full overflow-hidden rounded-[20px] ring-1 ring-white/[0.06] transition group-hover:ring-white/20 active:scale-[0.98] ${
            roomy ? "aspect-[16/10]" : "aspect-[5/4]"
          }`}
        >
          <MarketItemPreview item={item} me={me} />
        </button>
        <div className="flex items-center justify-between gap-1.5 pl-1">
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold">{item.label}</span>
            <span className="block truncate text-xs text-muted">{tileNote(item, isOwned(item, owned, isPremium))}</span>
          </span>
          {button(item)}
        </div>
      </li>
    );
  }

  const searchBox = (
    <div className="flex h-11 items-center gap-2.5 rounded-pill bg-surface px-4">
      <Search size={16} className="shrink-0 text-muted" aria-hidden />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search the marketplace"
        aria-label="Search the marketplace"
        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
      />
      {q && (
        <button type="button" onClick={() => setQ("")} aria-label="Clear" className="shrink-0 text-muted">
          <X size={15} />
        </button>
      )}
    </div>
  );
  const chips = (
    <div role="tablist" aria-label="Which things to show" className="no-scrollbar flex gap-1 overflow-x-auto">
      {SHELVES.map((s) => {
        const on = shelf === s.id;
        return (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={on}
            data-shelf={s.id}
            onClick={() => setShelf(s.id)}
            className={`h-9 shrink-0 rounded-xl px-4 text-[13px] font-bold transition-colors ${
              on ? "bg-white/[0.16] text-foreground" : "text-muted hover:text-foreground"
            }`}
          >
            {s.label}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="pb-24" data-desktop-wide={wide ? "" : undefined}>
      {wide ? (
        // The desktop's own heading, with the chips and the search beside it.
        // The page's bar (back arrow and title) is put away while this shows:
        // [data-market-bar] in globals.css.
        <div className="flex items-center justify-between gap-6 px-6 pt-8">
          <h1 className="text-[28px] font-extrabold tracking-tight">Marketplace</h1>
          <div className="flex items-center gap-3">
            {chips}
            <div className="w-[280px]">{searchBox}</div>
          </div>
        </div>
      ) : (
        browse && (
          <div className="flex flex-col gap-3 px-4 pt-3">
            {searchBox}
            {chips}
          </div>
        )
      )}

      {browse && items.length === 0 && (
        <p className="px-6 pt-10 text-center text-sm text-faint">
          {shelf === "yours"
            ? "Nothing of yours yet. Claim something and it turns up here."
            : `Nothing matches “${q.trim()}”.`}
        </p>
      )}
      {shopWindow ? (
        <ShopWindow all={all} me={me} tile={tile} button={button} onPreview={setPreviewing} />
      ) : (
        <ul className={wide ? "grid grid-cols-5 gap-x-5 gap-y-8 px-6 pt-7" : "grid grid-cols-2 gap-x-3.5 gap-y-6 px-4 pt-5"}>
          {items.map((i) => tile(i))}
        </ul>
      )}

      {browse && !wide && (
        <section className="mt-10 px-4">
          <h2 className="px-1 pb-3 text-base font-extrabold tracking-tight">Browse by kind</h2>
          <div className="grid grid-cols-2 gap-3">
            {CATEGORY_PAGES.map((cat) => (
              <Link
                key={cat.slug}
                href={`/marketplace/${cat.slug}`}
                className="rounded-[20px] bg-surface px-4 py-3.5 text-sm font-bold transition-transform active:scale-[0.98]"
              >
                {cat.label}
                <span className="mt-0.5 block text-xs font-normal text-muted">
                  {all.filter((i) => i.category === cat.category).length} to pick from
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
      <p className="mt-8 px-6 text-center text-[11px] text-faint">
        Buying means you agree to the{" "}
        <Link href="/terms#paid" className="underline hover:text-muted">
          paid features terms
        </Link>
        .
      </p>

      {previewing && (
        <MarketPreviewSheet
          item={previewing}
          siblings={items}
          me={me}
          owned={isOwned(previewing, owned, isPremium)}
          worn={isWorn(previewing, worn)}
          onWear={(on) => void wear(previewing, on)}
          native={native}
          configured={configured}
          busy={buying === previewing.id}
          onPick={setPreviewing}
          onBuy={() => void buy(previewing)}
          onClose={() => setPreviewing(null)}
        />
      )}
    </div>
  );
}

/**
 * Equip and Equipped stacked in one cell, so the button is as wide as the
 * longer word in both states and pressing it never moves the name beside it.
 * The Follow button does the same.
 */
function SameWidth({ word }: { word: "Equip" | "Equipped" }) {
  return (
    <span className="grid">
      <span className="col-start-1 row-start-1">{word}</span>
      <span aria-hidden className="invisible col-start-1 row-start-1">
        Equipped
      </span>
    </span>
  );
}

/**
 * The Marketplace front on a desktop, before any search or chip (MZ2): one
 * featured set on a wide banner, then a shelf per kind — its first few in
 * the curated order, with See all to the kind's own page.
 *
 * The banner says FEATURED, not "new this week" as the drawing did: nothing
 * records when an item arrived, and a banner that claims newness it cannot
 * know is a small lie on the front page.
 */
function ShopWindow({
  all,
  me,
  tile,
  button,
  onPreview,
}: {
  all: MarketItem[];
  me: Me;
  tile: (item: MarketItem, roomy?: boolean) => React.ReactNode;
  button: (item: MarketItem) => React.ReactNode;
  onPreview: (item: MarketItem) => void;
}) {
  const featuredPage = CATEGORY_PAGES.find((c) => c.slug === "nameplates") ?? CATEGORY_PAGES[0];
  const featured = showcaseOf(featuredPage, all);
  return (
    <div data-shop-window className="flex flex-col gap-10 px-6 pt-7">
      {featured && (
        <section data-featured className="flex items-center gap-10 overflow-hidden rounded-[28px] bg-surface px-9 py-10">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-muted">Featured</p>
            <h2 className="mt-1 truncate text-[34px] font-extrabold leading-tight tracking-tight">{featured.label}</h2>
            <p className="mt-1.5 text-[15px] text-foreground/70">{WHERE[featured.category]}</p>
            <div className="mt-5 flex items-center gap-2">
              {button(featured)}
              <button type="button" onClick={() => onPreview(featured)} className={BUTTON_QUIET}>
                Preview
              </button>
            </div>
          </div>
          {/* The nameplate itself, at twice the size a chat list draws it. */}
          <span aria-hidden className="block w-1/2 max-w-[540px] shrink-0 overflow-hidden rounded-[24px]">
            <span className="block h-[136px]">
              <MarketItemPreview item={featured} me={me} banner />
            </span>
          </span>
        </section>
      )}
      {CATEGORY_PAGES.map((page) => {
        const roomy = page.columns === 2;
        const shelf = filterAndSort(
          all.filter((i) => i.category === page.category),
          "all",
          "featured",
        ).slice(0, roomy ? 4 : 6);
        if (shelf.length === 0) return null;
        return (
          <section key={page.slug} data-market-shelf={page.slug}>
            <div className="flex items-center justify-between pb-3.5">
              <h2 className="text-lg font-extrabold tracking-tight">{page.label}</h2>
              <Link
                href={`/marketplace/${page.slug}`}
                className="flex items-center gap-0.5 text-[13px] font-bold text-muted hover:text-foreground"
              >
                See all
                <ChevronRight size={15} aria-hidden />
              </Link>
            </div>
            <ul className={`grid ${roomy ? "grid-cols-4 gap-5" : "grid-cols-6 gap-4"}`}>{shelf.map((i) => tile(i, roomy))}</ul>
          </section>
        );
      })}
    </div>
  );
}
