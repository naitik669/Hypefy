"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Search, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/ToastProvider";
import { Avatar } from "@/components/ui/Avatar";
import { AvatarFrame } from "@/components/ui/AvatarFrame";
import { withGlowRoom } from "@/components/ui/DisplayName";
import { Nameplate } from "@/components/ui/Nameplate";
import { ChatThemeDecor } from "@/components/messages/ChatThemeDecor";
import { LookStage, type LookMe } from "@/components/billing/LookStage";
import { findBubbleStyle } from "@/lib/bubble-styles";
import { bubbleCss } from "@/lib/chat-themes";
import { nameStyle } from "@/lib/cosmetics";
import {
  firstPick,
  inTab,
  isOwned,
  isWorn,
  itemAction,
  marketTab,
  MARKET_TABS,
  searchItems,
  standing,
  wornColumn,
  type MarketItem,
  type Worn,
} from "@/lib/marketplace";
import { formatInr } from "@/lib/billing/plans";
import { buyItem } from "@/lib/billing/checkout";
import { useFeature } from "@/lib/use-feature";
import { useWideShots } from "@/lib/wide-shots";

/**
 * The one button. A soft grey squircle, not lime (asked for on 29 Dec: lime
 * buttons hurt the eyes), so the items carry the colour.
 *
 * Two shades, the feed's own rule for Follow and Following: a thing to do
 * (Buy, See Premium, Equip) is the lighter one, and a state you are already
 * in (Equipped) is the darker one, hollow with grey words.
 */
const BUTTON =
  "inline-flex h-12 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-2xl border px-6 text-[15px] font-extrabold transition active:scale-[0.98] disabled:opacity-60";
const BUTTON_DO = `${BUTTON} border-white/[0.06] bg-white/[0.13] text-foreground hover:bg-white/20`;
const BUTTON_DONE = `${BUTTON} border-border bg-transparent text-muted hover:text-foreground`;

/**
 * The Marketplace, "Try it on" (his pick, 29 Dec 2026): you at the top, a tab
 * for each kind of thing below, and one button. Tapping a thing puts it on
 * you up there; nothing is saved until the button is pressed. What you try
 * stays on as you move between tabs, so a whole look can be built, and the
 * button is always about the last thing tapped.
 *
 * On a phone your picture and the button hold still and only the things
 * scroll. A very short screen has no room for that, so there the page scrolls
 * as one and the button alone stays put. With a mouse and room it is two
 * columns, you beside the things: a difference the screen forces, since the
 * Expo app has no desktop shape.
 *
 * Inside the Android app nothing can be bought (Play's rules), but everything
 * can still be tried on.
 */
export function MarketBrowse({
  items: all,
  start,
  configured,
  isPremium,
  owned: initialOwned,
  me,
  verified,
  userId,
  worn: initialWorn,
}: {
  items: MarketItem[];
  /** The tab to open on, by its address. */
  start: string;
  configured: boolean;
  isPremium: boolean;
  owned: string[];
  me: LookMe;
  verified: boolean;
  userId: string;
  worn: Worn;
}) {
  const router = useRouter();
  const toast = useToast();
  // The purchase rule, not a platform check: the stores require their own
  // billing for digital goods and Hypefy bills through Razorpay, so the
  // registry answers for every client at once.
  const native = useFeature("purchase").state === "unavailable";
  const wide = useWideShots();

  const tabs = MARKET_TABS.filter((t) => inTab(all, t).length > 0);
  const [tab, setTab] = useState(marketTab(start) ?? MARKET_TABS[0]);
  const [q, setQ] = useState("");
  const [owned, setOwned] = useState(initialOwned);
  /** What you really have on, as the server knows it. */
  const [worn, setWorn] = useState(initialWorn);
  /** The last thing tapped: the one the button is about. */
  const [picked, setPicked] = useState(() => firstPick(all, tab, initialWorn));
  /** What the picture shows: what you wear, with what you are trying over it. */
  const [look, setLook] = useState<Worn>(() => tryOn(initialWorn, picked));
  const [buying, setBuying] = useState(false);
  const [saving, setSaving] = useState(false);

  // A search looks through every kind, whichever tab was open.
  const searching = wide && q.trim() !== "";
  const items = useMemo(() => (searching ? searchItems(all, q) : inTab(all, tab)), [all, q, searching, tab]);

  const actionFor = (item: MarketItem) =>
    itemAction(item, { owned: isOwned(item, owned, isPremium), native, configured, worn: isWorn(item, worn) });

  function pick(item: MarketItem) {
    setPicked(item);
    setLook((l) => tryOn(l, item));
  }

  /**
   * Put an item on for real, or take it off. One of each kind is worn at a
   * time, so putting on a second frame replaces the first.
   */
  async function wear(item: MarketItem, on: boolean) {
    const column = wornColumn(item);
    if (!column || saving) return;
    setSaving(true);
    const before = worn[column];
    const put = (id: string | null) => {
      setWorn((w) => ({ ...w, [column]: id }));
      setLook((l) => ({ ...l, [column]: id }));
    };
    put(on ? item.id : null);
    const patch: Partial<Worn> = { [column]: on ? item.id : null };
    const { error } = await createClient().from("profiles").update(patch).eq("id", userId);
    setSaving(false);
    if (error) {
      setWorn((w) => ({ ...w, [column]: before }));
      setLook((l) => ({ ...l, [column]: item.id }));
      toast(error.message.includes("Not unlocked") ? "That one isn't yours yet" : "Couldn't change that. Try again.", "error");
      return;
    }
    toast(on ? `${item.label} is equipped` : `${item.label} is off`, "success");
    router.refresh();
  }

  async function buy(item: MarketItem) {
    if (buying) return;
    setBuying(true);
    const result = await buyItem(item.id);
    setBuying(false);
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

  function button(item: MarketItem) {
    const action = actionFor(item);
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
            See Premium
          </Link>
        );
      case "buy":
        return (
          <button
            type="button"
            onClick={() => void buy(item)}
            disabled={buying}
            aria-label={`Buy ${item.label} for ${formatInr(action.pricePaise)}`}
            className={BUTTON_DO}
          >
            {buying && <Loader2 size={16} className="animate-spin" />}
            Buy {formatInr(action.pricePaise)}
          </button>
        );
      default:
        // Cannot be bought here. The line beside it says why.
        return null;
    }
  }

  const stage = (
    <LookStage
      me={me}
      look={{
        frame: look.avatar_decoration,
        font: look.name_font,
        glow: look.name_glow,
        plate: look.nameplate,
        bubble: look.bubble_style,
      }}
      wide={wide}
      compact
      label="You, trying it on"
      verified={verified}
    />
  );

  const buyBar = picked && (
    <div data-market-buy className="flex min-h-12 items-center gap-4">
      <span className="min-w-0 flex-1" aria-live="polite">
        <span className="block truncate text-base font-extrabold">{picked.label}</span>
        <span className="block truncate text-[13px] text-muted">{standing(picked, actionFor(picked), formatInr).line}</span>
      </span>
      {button(picked)}
    </div>
  );

  const tabRow = (
    <div role="group" aria-label="Kinds of things" className="no-scrollbar flex min-w-0 gap-1 overflow-x-auto">
      {tabs.map((t) => {
        const on = !searching && t.column === tab.column;
        return (
          <button
            key={t.slug}
            type="button"
            aria-pressed={on}
            data-tab={t.slug}
            onClick={() => {
              setTab(t);
              setQ("");
            }}
            className={`h-10 shrink-0 rounded-xl px-3.5 text-[13px] font-bold transition-colors ${
              on ? "bg-white/[0.16] text-foreground" : "text-muted hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );

  const things = (
    <>
      {items.length === 0 && <p className="pt-10 text-center text-sm text-faint">Nothing matches “{q.trim()}”.</p>}
      <ul className={`grid gap-2.5 ${wide ? "grid-cols-3" : "grid-cols-2"}`}>
        {items.map((item) => (
          <li key={item.id} className="min-w-0">
            <Thing
              item={item}
              me={me}
              wide={wide}
              on={look[wornColumn(item)!] === item.id}
              word={standing(item, actionFor(item), formatInr).word}
              onPick={() => pick(item)}
            />
          </li>
        ))}
      </ul>
      <p className="mt-6 text-center text-[11px] text-faint">
        Buying means you agree to the{" "}
        <Link href="/terms#paid" className="underline hover:text-muted">
          paid features terms
        </Link>
        .
      </p>
    </>
  );

  if (wide) {
    return (
      <div data-desktop-wide="" className="px-6 pb-16 pt-8">
        {/* The desktop's own heading: the page's bar is put away while this
            shows ([data-market-bar] in globals.css). */}
        <h1 className="text-[28px] font-extrabold tracking-tight">Marketplace</h1>
        <div className="mt-6 flex items-start gap-8 xl:gap-10">
          <div className="sticky top-8 w-[320px] shrink-0 xl:w-[400px]">
            {stage}
            <div className="mt-4 rounded-[20px] bg-surface p-4 xl:p-5">{buyBar}</div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-5 flex items-center justify-between gap-4">
              {tabRow}
              <div className="flex h-11 w-[130px] shrink-0 items-center xl:w-[190px] gap-2.5 rounded-2xl bg-surface px-3.5">
                <Search size={16} className="shrink-0 text-muted" aria-hidden />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search"
                  aria-label="Search the marketplace"
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
                />
                {q && (
                  <button type="button" onClick={() => setQ("")} aria-label="Clear" className="shrink-0 text-muted">
                    <X size={15} />
                  </button>
                )}
              </div>
            </div>
            {things}
          </div>
        </div>
      </div>
    );
  }

  return (
    // Exactly what is left between the page's bar and the nav bar. The shell
    // ends every page a little short of the nav; the negative margin takes
    // that back, so the button's strip sits on the nav with no gap.
    <div
      data-market-phone
      className="mb-[calc(var(--nav-edge)-var(--nav-space))] flex flex-col [@media(min-height:640px)]:h-[calc(100dvh-3.5rem-var(--sat)-var(--nav-edge))]"
    >
      <div className="shrink-0 px-4 pt-3">
        {stage}
        <div className="-mx-1 mt-3">{tabRow}</div>
      </div>
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-5 pt-3">{things}</div>
      <div className="sticky bottom-[var(--nav-edge)] z-10 shrink-0 border-t border-white/[0.07] bg-surface px-5 py-3">{buyBar}</div>
    </div>
  );
}

/** A look with one more thing on it. */
function tryOn(look: Worn, item: MarketItem | undefined): Worn {
  const column = item && wornColumn(item);
  return column ? { ...look, [column]: item.id } : look;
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

/** One thing to try: its picture, its name, and how it stands with you. */
function Thing({
  item,
  me,
  wide,
  on,
  word,
  onPick,
}: {
  item: MarketItem;
  me: LookMe;
  wide: boolean;
  on: boolean;
  word: string;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onPick}
      className="relative block w-full overflow-hidden rounded-[18px] bg-surface text-left transition active:scale-[0.98]"
    >
      <span aria-hidden className={`relative flex items-center justify-center overflow-hidden ${wide ? "h-[124px]" : "h-[72px]"}`}>
        <Art item={item} me={me} size={wide ? 72 : 46} />
      </span>
      <span className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1.5">
        <span className="truncate text-[13px] font-bold">{item.label}</span>
        <span className="shrink-0 text-xs font-semibold text-muted">{word}</span>
      </span>
      {/* Over the art, so a nameplate does not paint across its own ring. */}
      <span
        aria-hidden
        className={`pointer-events-none absolute inset-0 rounded-[18px] border-2 ${on ? "border-[#dcdcd7]" : "border-transparent"}`}
      />
    </button>
  );
}

/** The thing by itself. Seeing it on you is what the picture above is for. */
function Art({ item, me, size }: { item: MarketItem; me: LookMe; size: number }) {
  switch (item.category) {
    case "nameplate":
      return <Nameplate id={item.id} className="inset-0" />;
    case "frame":
      return (
        <AvatarFrame id={item.id} size={size}>
          <Avatar name={me.name} hue={me.hue} size={size} src={me.avatarUrl ?? undefined} />
        </AvatarFrame>
      );
    case "bubble": {
      const bubble = findBubbleStyle(item.id);
      if (!bubble) return null;
      const css = bubbleCss(bubble.bubble);
      return (
        <span
          className={`relative rounded-2xl rounded-br-md px-3.5 py-1.5 text-sm font-semibold ${css.className}`}
          style={css.style}
        >
          {bubble.decor && <ChatThemeDecor decor={bubble.decor} mine />}
          hey you
        </span>
      );
    }
    case "name": {
      const glow = wornColumn(item) === "name_glow";
      return (
        <span
          className="max-w-full truncate px-3 py-3 text-2xl font-bold"
          style={withGlowRoom(nameStyle({ name_font: glow ? null : item.id, name_glow: glow ? item.id : null, is_premium: true }))}
        >
          {me.name.split(" ")[0] || "You"}
        </span>
      );
    }
  }
}
