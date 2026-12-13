"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Flag, Loader2, Send } from "lucide-react";
import { PACK_CARD_BUTTON, formatPackCode, packByline, type StickerPack } from "@hypefy/core/sticker-packs";
import { createClient } from "@/lib/supabase/client";
import { packByCode, savePack } from "@/lib/sticker-pack-store";
import { RETURN_COOKIE, RETURN_MAX_AGE_S } from "@/lib/return-path";
import { PackCover } from "@/components/stickers/PackCover";
import { StickerImage } from "@/components/stickers/StickerImage";
import { PackShareSheet } from "@/components/stickers/PackShareSheet";
import { NO_PACK } from "@/components/stickers/PackFinder";
import { ReportSheet } from "@/components/ui/ReportSheet";

/** What the page's button is: the pack's answer is already about whoever asked. */
export function packPageAction(pack: Pick<StickerPack, "mine" | "saved">, signedIn: boolean): "join" | "mine" | "added" | "add" {
  if (!signedIn) return "join";
  return pack.mine ? "mine" : pack.saved ? "added" : "add";
}

/**
 * A pack's own page: the cover, the name, who made it, every sticker in
 * it, and one button. Signed out it says "Join Hypefy to add", and signing
 * up comes back here.
 */
export function PackPage({ code, viewerId }: { code: string | null; viewerId: string | null }) {
  const [supabase] = useState(createClient);
  const [pack, setPack] = useState<StickerPack | null | undefined>(code ? undefined : null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [reporting, setReporting] = useState(false);

  useEffect(() => {
    if (!code) return;
    let live = true;
    void packByCode(supabase, code).then((r) => {
      if (!live) return;
      if (r.ok) setPack(r.value);
      else setError(r.error);
    });
    return () => { live = false; };
  }, [supabase, code]);

  async function add() {
    if (!pack) return;
    setBusy(true);
    setAddError(null);
    const res = await savePack(supabase, pack.code);
    setBusy(false);
    if (!res.ok) return setAddError(res.error === "No such pack" ? NO_PACK : res.error);
    setPack(res.value);
  }

  function join() {
    // Noted the way the proxy notes a signed-out visitor's destination, so
    // signing up lands back on this pack (src/lib/return-path.ts).
    document.cookie = `${RETURN_COOKIE}=${encodeURIComponent(window.location.pathname)}; path=/; max-age=${RETURN_MAX_AGE_S}; samesite=lax`;
    window.location.assign("/onboarding");
  }

  if (error) {
    return <Notice title="Couldn't open this pack" text={error} />;
  }
  if (pack === undefined) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <Loader2 size={26} className="animate-spin text-faint" aria-label="Loading" />
      </div>
    );
  }
  if (pack === null) {
    return <Notice title="This pack can't be opened" text={NO_PACK} />;
  }

  const action = packPageAction(pack, !!viewerId);
  const owner = pack.owner.username ? `/u/${pack.owner.username}` : null;

  return (
    <div className="mx-auto flex w-full max-w-[560px] flex-col items-center px-4 pb-16 pt-10">
      <PackCover stickers={pack.stickers} coverId={pack.coverStickerId} size={132} />
      <h1 className="mt-4 text-center text-[22px] font-extrabold">{pack.name}</h1>
      <p className="mt-1 text-[12.5px] font-semibold text-muted">
        {owner && !pack.mine ? <Link href={owner} className="hover:text-foreground">{packByline(pack)}</Link> : packByline(pack)}
      </p>
      <p className="mt-1 text-[11px] font-bold tracking-[0.1em] text-faint">{formatPackCode(pack.code)}</p>

      <div className="mt-5 flex w-full max-w-[360px] flex-col gap-2">
        {action === "add" ? (
          <button
            type="button"
            onClick={() => void add()}
            disabled={busy}
            className="flex h-12 items-center justify-center rounded-2xl bg-[#a3e635] text-[14px] font-extrabold text-[#0a0a0a] disabled:opacity-70"
          >
            {busy ? <Loader2 size={16} className="animate-spin" aria-label="Adding" /> : PACK_CARD_BUTTON.add}
          </button>
        ) : action === "join" ? (
          <button type="button" onClick={join} className="flex h-12 items-center justify-center rounded-2xl bg-foreground text-[14px] font-extrabold text-background">
            Join Hypefy to add
          </button>
        ) : (
          <span data-pack-page-done className="flex h-12 items-center justify-center gap-1.5 rounded-2xl bg-surface text-[14px] font-bold text-muted">
            <Check size={15} />
            {PACK_CARD_BUTTON[action]}
          </span>
        )}
        {addError && <p role="alert" className="text-center text-[12px] text-danger">{addError}</p>}
        {viewerId && (pack.mine || pack.audience === "link") && (
          <button type="button" onClick={() => setSharing(true)} className="flex h-11 items-center justify-center gap-2 rounded-2xl bg-surface text-[13px] font-bold text-foreground">
            <Send size={15} />
            Share
          </button>
        )}
      </div>

      <div className="mt-8 grid w-full grid-cols-3 gap-2 sm:grid-cols-4">
        {pack.stickers.map((s) => (
          <span key={s.id} className="flex aspect-square items-center justify-center rounded-[14px] bg-white/[0.03] p-2">
            <StickerImage sticker={s} box={{ width: 96, height: 96 }} />
          </span>
        ))}
      </div>

      {viewerId && !pack.mine && (
        <button type="button" onClick={() => setReporting(true)} className="mt-8 flex items-center gap-1.5 text-[12px] font-semibold text-faint hover:text-danger">
          <Flag size={13} />
          Report pack
        </button>
      )}

      {sharing && viewerId && <PackShareSheet pack={pack} currentUserId={viewerId} onClose={() => setSharing(false)} />}
      {reporting && viewerId && (
        <ReportSheet open onClose={() => setReporting(false)} targetType="sticker_pack" targetId={pack.id} currentUserId={viewerId} />
      )}
    </div>
  );
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center gap-2 px-8 text-center">
      <p className="text-base font-bold">{title}</p>
      <p className="max-w-xs text-sm text-muted">{text}</p>
    </div>
  );
}
