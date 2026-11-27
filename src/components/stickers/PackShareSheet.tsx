"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Download, Link2, Loader2, QrCode, ScanLine, Search, Send, X } from "lucide-react";
import { formatPackCode, packByline, packLink, type StickerPack } from "@hypefy/core/sticker-packs";
import { createClient } from "@/lib/supabase/client";
import { sendPack } from "@/lib/sticker-pack-store";
import { loadInboxRows } from "@/app/(app)/messages/load-rows";
import type { InboxRow } from "@/components/messages/MessagesInbox";
import { Avatar } from "@/components/ui/Avatar";
import { PackQrBanner, PackQrSquare, packQrFileName, packQrImage, type QrShape } from "@/components/stickers/PackQr";

export type ShareRoad = "hypefy" | "link" | "code";

const ROADS: { id: ShareRoad; label: string; icon: typeof Send }[] = [
  { id: "hypefy", label: "In Hypefy", icon: Send },
  { id: "link", label: "Link", icon: Link2 },
  { id: "code", label: "Code & QR", icon: QrCode },
];

/**
 * Sharing a pack (boards g4 and g5): three roads.
 *
 *  - In Hypefy: your chats, pick one or several, and the pack card goes to
 *    each as your own message (send_sticker_pack).
 *  - Link: the pack's page, /stickers/p/<code>, which opens signed in or out.
 *  - Code & QR: the eight characters and the code a camera reads, as a
 *    banner by default and a square to save, with Scan one for going the
 *    other way.
 *
 * A pack only for the people you send it to has no link or code to hand
 * out — sending it in a chat is what lets them in — so only In Hypefy is
 * offered for it. The server would refuse a stranger anyway; the sheet
 * just doesn't pretend otherwise.
 */
export function PackShareSheet({
  pack,
  currentUserId,
  onScan,
  onClose,
}: {
  pack: StickerPack;
  currentUserId: string;
  /** Scan one, from the Code & QR road. */
  onScan?: () => void;
  onClose: () => void;
}) {
  const open = pack.audience === "link";
  const [road, setRoad] = useState<ShareRoad>("hypefy");

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const body = (
    <div className="fixed inset-0 z-[80] flex items-stretch justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Share ${pack.name}`}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full flex-col overflow-hidden bg-background sm:h-[min(720px,90vh)] sm:w-[460px] sm:rounded-3xl sm:border sm:border-border sm:bg-elevated"
      >
        <header className="flex shrink-0 items-center gap-3 px-4 pb-1 pt-4">
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-white/5 hover:text-foreground">
            <X size={20} />
          </button>
          <span className="flex min-w-0 flex-1 flex-col leading-tight">
            <span className="truncate text-[15px] font-extrabold">Share “{pack.name}”</span>
            <span className="text-[11.5px] font-semibold text-muted">{packByline(pack)}</span>
          </span>
        </header>

        <div role="tablist" aria-label="How to share it" className="flex shrink-0 gap-2 px-4 pt-3">
          {ROADS.filter((r) => open || r.id === "hypefy").map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={road === id}
              onClick={() => setRoad(id)}
              className={`flex h-[66px] flex-1 flex-col items-center justify-center gap-1.5 rounded-2xl text-[11px] font-bold transition ${
                road === id ? "bg-white/[0.10] text-[#e4e4e4]" : "bg-surface text-foreground hover:bg-white/[0.06]"
              }`}
            >
              <Icon size={18} />
              {label}
            </button>
          ))}
        </div>
        {!open && (
          <p className="mx-5 mt-2.5 shrink-0 text-center text-[11.5px] leading-snug text-muted">
            Only the people you send this pack to can add it, so it has no link or code to hand out.
          </p>
        )}

        {road === "hypefy" && <InHypefy pack={pack} currentUserId={currentUserId} />}
        {road === "link" && open && <LinkRoad pack={pack} />}
        {road === "code" && open && <CodeRoad pack={pack} onScan={onScan} />}
      </div>
    </div>
  );
  return typeof document === "undefined" ? null : createPortal(body, document.body);
}

function origin() {
  return typeof window === "undefined" ? "https://app.hypefy.chat" : window.location.origin;
}

/* ── In Hypefy ─────────────────────────────────────────────────────────── */

function InHypefy({ pack, currentUserId }: { pack: StickerPack; currentUserId: string }) {
  const supabase = createClient();
  const [rows, setRows] = useState<InboxRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [sent, setSent] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadInboxRows(supabase as never, currentUserId, "normal")
      .then((r) => { if (live) setRows(r.filter((x) => !x.isRequest)); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the client is recreated each render; the user is what matters
  }, [currentUserId]);

  const q = query.trim().toLowerCase();
  const shown = (rows ?? []).filter((r) => !q || r.name.toLowerCase().includes(q) || (r.username ?? "").toLowerCase().includes(q));
  const name = (id: string) => rows?.find((r) => r.id === id)?.name ?? "chat";

  async function send() {
    setBusy(true);
    setError(null);
    // One after another, so a refusal names the chat it stopped at and the
    // ones before it are known to have gone.
    for (const id of picked) {
      const res = await sendPack(supabase, id, pack.id);
      if (!res.ok) {
        setBusy(false);
        setError(`Couldn't send to ${name(id)}: ${res.error}`);
        return;
      }
      setSent((s) => [...s, id]);
      setPicked((p) => p.filter((x) => x !== id));
    }
    setBusy(false);
  }

  const label =
    picked.length === 0 ? "Pick who to send it to"
    : picked.length === 1 ? `Send to ${name(picked[0])}`
    : `Send to ${picked.length} chats`;

  return (
    <>
      <div className="relative mx-4 mt-3 shrink-0">
        <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search people and groups"
          aria-label="Search people and groups"
          className="h-[42px] w-full rounded-[14px] border border-border bg-surface pl-10 pr-3 text-[13.5px] text-foreground outline-none placeholder:text-faint focus:border-white/25"
        />
      </div>
      <p className="shrink-0 px-[18px] pb-1 pt-3 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">Recent</p>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {failed ? (
          <p className="pt-6 text-center text-sm text-muted">Couldn&apos;t load your chats.</p>
        ) : rows === null ? (
          <div className="flex justify-center pt-8"><Loader2 size={20} className="animate-spin text-faint" /></div>
        ) : shown.length === 0 ? (
          <p className="pt-6 text-center text-xs text-faint">{q ? "No chats match." : "Your chats show up here."}</p>
        ) : (
          shown.map((r) => {
            const on = picked.includes(r.id);
            const done = sent.includes(r.id);
            return (
              <button
                key={r.id}
                type="button"
                role="checkbox"
                aria-checked={on || done}
                disabled={done || busy}
                onClick={() => setPicked((p) => (on ? p.filter((x) => x !== r.id) : [...p, r.id]))}
                className="flex w-full items-center gap-3 px-4 py-[9px] text-left hover:bg-white/[0.03] disabled:opacity-80"
              >
                <Avatar name={r.name} hue={r.hue} size={42} src={r.avatarUrl ?? undefined} />
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                  <b className="truncate text-[14px] font-bold">{r.name}</b>
                  <span className="truncate text-[11.5px] font-semibold text-muted">
                    {done ? "Sent" : r.isGroup ? `${r.memberCount} members` : r.username ? `@${r.username}` : ""}
                  </span>
                </span>
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-[1.5px] ${on || done ? "border-[#a3e635] bg-[#a3e635] text-[#0a0a0a]" : "border-[#3a3a3a]"}`}>
                  {(on || done) && <Check size={13} strokeWidth={3} />}
                </span>
              </button>
            );
          })
        )}
      </div>
      {error && <p role="alert" className="mx-5 mt-2 shrink-0 text-center text-[12px] text-danger">{error}</p>}
      <div className="shrink-0 px-4 pb-5 pt-3">
        <button
          type="button"
          disabled={picked.length === 0 || busy}
          onClick={() => void send()}
          className="flex h-12 w-full items-center justify-center rounded-2xl bg-foreground text-[14px] font-extrabold text-background transition disabled:opacity-40"
        >
          {busy ? <Loader2 size={16} className="animate-spin" aria-label="Sending" /> : sent.length > 0 && picked.length === 0 ? `Sent to ${sent.length === 1 ? name(sent[0]) : `${sent.length} chats`}` : label}
        </button>
      </div>
    </>
  );
}

/* ── Link ──────────────────────────────────────────────────────────────── */

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function LinkRoad({ pack }: { pack: StickerPack }) {
  const link = packLink(origin(), pack.code);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  return (
    <div className="flex flex-1 flex-col gap-3 px-4 pt-5">
      <div className="flex items-center gap-2 rounded-[14px] border border-border bg-surface px-3.5 py-3">
        <span data-pack-link className="min-w-0 flex-1 truncate text-[13px] font-semibold">{link}</span>
      </div>
      <p className="px-1 text-[12px] leading-snug text-muted">
        Anyone with the link can open the pack and add it. Without Hypefy, it asks them to join first.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={async () => { if (await copy(link)) { setCopied(true); setTimeout(() => setCopied(false), 1500); } }}
          className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-foreground text-[14px] font-extrabold text-background"
        >
          {copied ? <Check size={16} /> : <Copy size={16} />}
          {copied ? "Copied" : "Copy link"}
        </button>
        {canShare && (
          <button
            type="button"
            onClick={() => void navigator.share({ title: pack.name, text: `${pack.name} · a sticker pack on Hypefy`, url: link }).catch(() => {})}
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-surface text-[14px] font-extrabold text-foreground"
          >
            <Send size={16} />
            Share
          </button>
        )}
      </div>
    </div>
  );
}

/* ── Code & QR ─────────────────────────────────────────────────────────── */

function CodeRoad({ pack, onScan }: { pack: StickerPack; onScan?: () => void }) {
  const link = packLink(origin(), pack.code);
  const [shape, setShape] = useState<QrShape>("banner");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function saveImage() {
    setBusy(true);
    setNote(null);
    const blob = await packQrImage(shape, pack, link);
    setBusy(false);
    if (!blob) return setNote("Couldn't make the picture.");
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = packQrFileName(pack, shape);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function share() {
    setNote(null);
    const blob = await packQrImage(shape, pack, link);
    const file = blob ? new File([blob], packQrFileName(pack, shape), { type: "image/png" }) : null;
    const data: ShareData = { title: pack.name, text: `${pack.name} · ${formatPackCode(pack.code)}`, url: link };
    if (file && navigator.canShare?.({ files: [file] })) data.files = [file];
    if (typeof navigator.share === "function") {
      await navigator.share(data).catch(() => {});
      return;
    }
    setNote((await copy(link)) ? "Link copied." : "Couldn't share it.");
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div role="radiogroup" aria-label="Shape" className="mx-4 mt-3 flex shrink-0 gap-0.5 rounded-[14px] bg-surface p-[3px]">
        {(["banner", "square"] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={shape === s}
            onClick={() => setShape(s)}
            className={`h-8 flex-1 rounded-[11px] text-[12.5px] font-bold transition ${shape === s ? "bg-elevated text-foreground" : "text-muted hover:text-foreground"}`}
          >
            {s === "banner" ? "Banner" : "Square"}
          </button>
        ))}
      </div>
      <div className="px-4 pt-4">
        {shape === "banner" ? (
          <div className="flex flex-col gap-3">
            <PackQrBanner pack={pack} link={link} />
            <PackQrBanner pack={pack} link={link} light />
          </div>
        ) : (
          <PackQrSquare pack={pack} link={link} />
        )}
      </div>
      <div className="flex shrink-0 gap-2 px-4 pt-4">
        <RoadButton onClick={() => void saveImage()} icon={busy ? Loader2 : Download} spin={busy} label="Save image" />
        <RoadButton onClick={() => void share()} icon={Send} label="Share" />
        {onScan && <RoadButton onClick={onScan} icon={ScanLine} label="Scan one" />}
      </div>
      {note && <p role="status" className="px-5 pt-2 text-center text-[12px] text-muted">{note}</p>}
      <p className="px-6 pb-5 pt-3 text-center text-[12px] leading-snug text-muted">
        {shape === "banner"
          ? "Lies along the bottom of a Show or a screenshot without covering it. Any phone camera reads the little square."
          : "The pack's cover sits in the middle, so a screenshot of it still says whose it is."}
      </p>
    </div>
  );
}

function RoadButton({ onClick, icon: Icon, label, spin }: { onClick: () => void; icon: typeof Send; label: string; spin?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-16 flex-1 flex-col items-center justify-center gap-1.5 rounded-2xl bg-surface text-[11px] font-bold text-foreground hover:bg-white/[0.06]"
    >
      <Icon size={18} className={spin ? "animate-spin" : ""} />
      {label}
    </button>
  );
}
