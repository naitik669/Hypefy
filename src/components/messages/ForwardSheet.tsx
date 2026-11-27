"use client";

import { useEffect, useState } from "react";
import { Search, Check, Loader2 } from "lucide-react";
import { ShareIcon } from "@/components/ui/ShareIcon";
import { createClient } from "@/lib/supabase/client";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Avatar } from "@/components/ui/Avatar";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/ToastProvider";
import { forwardSticker } from "@/lib/sticker-store";
import { readMediaSize, sizeMeta } from "@/lib/chat-media-size";
import { canSendForward, forwardToEach, toggleRecipient, type DeliverResult } from "@hypefy/core/chat-forward-pick";
import { sendPack } from "@/lib/sticker-pack-store";
import { readPackCard } from "@hypefy/core/sticker-packs";

type Friend = {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
};

export type ForwardableMsg = {
  kind: string;
  body: string | null;
  post_id?: string | null;
  shot_id?: string | null;
  /** A sticker is forwarded by which sticker it is (send_sticker, 0220). */
  metadata?: unknown;
};

/**
 * Forward a message to friends' DMs. Rows are ticked, not sent: nothing
 * leaves until Send, which appears once somebody is picked. Each copy goes
 * via send_message (same kind and content) with the forwarded flag set.
 */
export function ForwardSheet({
  open,
  onClose,
  msg,
  msgs,
}: {
  open: boolean;
  onClose: () => void;
  msg?: ForwardableMsg | null;
  /**
   * Several at once, from the thread's selection mode. One or the other:
   * a single `msg` is the common case and stays the simple call.
   */
  msgs?: ForwardableMsg[];
}) {
  const supabase = createClient();
  const toast = useToast();
  const [friends, setFriends] = useState<Friend[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  /** Who is ticked. A tap only picks; nothing leaves until Send. */
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // Whichever way it was called. Empty means nothing to send, which
  // is not an error — the thread simply has nothing selected.
  const sending = msgs ?? (msg ? [msg] : []);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setLoading(false); return; }
      const [followingRes, followerRes] = await Promise.all([
        supabase.from("follows").select("following_id").eq("follower_id", user.id).limit(100),
        supabase.from("follows").select("follower_id").eq("following_id", user.id).limit(100),
      ]);
      const ids = new Set<string>();
      followingRes.data?.forEach((r: any) => ids.add(r.following_id));
      followerRes.data?.forEach((r: any) => ids.add(r.follower_id));
      ids.delete(user.id);
      if (ids.size === 0) { setFriends([]); setLoading(false); return; }
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, display_name, username, avatar_hue, avatar_url")
        .in("id", [...ids])
        .eq("profile_completed", true)
        .limit(80);
      setFriends((profiles ?? []) as Friend[]);
      setLoading(false);
    })();
  }, [open, supabase]);

  useEffect(() => {
    if (!open) { setQuery(""); setPicked(new Set()); setBusy(false); }
  }, [open]);

  /**
   * Everything picked in the thread, to one person. Answers rather than
   * toasting, so the caller can say who it stopped at and keep them
   * picked for another try.
   */
  async function deliverTo(friendId: string): Promise<DeliverResult> {
    const { data: convId, error: convErr } = await supabase.rpc("get_or_create_dm", { p_other: friendId });
    if (convErr || !convId) {
      // A block or a dropped connection, said rather than swallowed: a row
      // that silently went back to how it looked invites tapping again.
      return { ok: false, error: convErr?.message ?? "Couldn't open a chat with them." };
    }
    // In the order they were written, one after another rather than all
    // at once: they arrive as a run of messages, and firing them together
    // would let the server decide what order a conversation happened in.
    for (const one of sending) {
      // A sticker has no body to copy: it goes again as the same sticker.
      if (one.kind === "sticker") {
        const sent = await forwardSticker(supabase, convId, one);
        if (!sent.ok) return { ok: false, error: sent.error };
        continue;
      }
      // A pack card goes again as the same pack. The server decides whether
      // it may: a people-only pack can only be sent by the person who made it.
      if (one.kind === "sticker_pack") {
        const card = readPackCard(one);
        const sent = card ? await sendPack(supabase, convId, card.packId) : { ok: false as const, error: "That pack can't be forwarded." };
        if (!sent.ok) return { ok: false, error: sent.error };
        continue;
      }
      const { error } = await supabase.rpc("send_message", {
        p_conversation_id: convId,
        p_body: one.body ?? undefined,
        p_kind: one.kind,
        p_post_id: one.post_id ?? undefined,
        p_reply_to_id: undefined,
        p_shot_id: one.shot_id ?? undefined,
        // Said about the message rather than inside it (0177). This used
        // to prefix the body with "Forwarded: ", which the thread could
        // not style, the inbox preview repeated, a second forward wrote
        // again — and which only text ever got, so a forwarded photo or
        // voice note said nothing at all.
        // A photo, video or GIF keeps its shape (chat-media-size).
        p_metadata: { forwarded: true, ...sizeMeta(readMediaSize(one.metadata as { w?: unknown; h?: unknown } | null)) },
      });
      if (error) {
        // Named rather than counted: "3 of 5 sent" is worse than knowing
        // which one stopped, because the rest are already there.
        return { ok: false, error: error.message };
      }
    }
    return { ok: true };
  }

  async function send() {
    if (!canSendForward(picked, busy) || sending.length === 0) return;
    setBusy(true);
    // In the order they appear in the list, so "it stopped at Anup" means
    // everyone above Anup has it.
    const order = friends.map((f) => f.id).filter((id) => picked.has(id));
    const { sent, failed } = await forwardToEach(order, deliverTo);
    setBusy(false);
    if (failed) {
      // Whoever already got it is unticked, so Send again only goes to the
      // ones still waiting and nobody gets it twice.
      setPicked((p) => {
        const next = new Set(p);
        for (const id of sent) next.delete(id);
        return next;
      });
      const who = friends.find((f) => f.id === failed.id);
      const name = who?.display_name ?? who?.username ?? "them";
      toast(`Couldn't send to ${name}: ${failed.error}`, "error");
      return;
    }
    toast(sent.length === 1 ? "Sent" : `Sent to ${sent.length} people`);
    onClose();
  }

  const q = query.trim().toLowerCase();
  const visible = q
    ? friends.filter(
        (f) =>
          (f.display_name ?? "").toLowerCase().includes(q) ||
          (f.username ?? "").toLowerCase().includes(q),
      )
    : friends;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Forward to"
      // Only once somebody is picked. A Send with nobody to send to is a
      // button that can only fail, and its arrival is the sign the tap
      // worked.
      footer={
        canSendForward(picked, busy) || busy ? (
          <button
            type="button"
            onClick={() => void send()}
            disabled={busy}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent text-sm font-bold text-accent-ink transition-transform active:scale-[0.98] disabled:opacity-70"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : picked.size === 1 ? "Send" : `Send to ${picked.size}`}
          </button>
        ) : undefined
      }
    >
      <div className="relative pb-3">
        <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -mt-1.5 -translate-y-1/2 text-faint" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search people…"
          className="input pl-10"
        />
      </div>

      <div className="flex min-h-[220px] flex-col pb-3">
        {loading ? (
          <div className="flex flex-1 items-center justify-center py-10">
            <Loader2 size={22} className="animate-spin text-faint" />
          </div>
        ) : visible.length === 0 ? (
          <EmptyState icon={ShareIcon} title="No one to forward to" text="Follow people to message them." variant="compact" />
        ) : (
          visible.map((f) => {
            const name = f.display_name ?? f.username ?? "User";
            const on = picked.has(f.id);
            return (
              <button
                key={f.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => setPicked((p) => toggleRecipient(p, f.id))}
                disabled={busy}
                className="flex w-full items-center gap-3 rounded-xl px-1 py-2 text-left transition-colors hover:bg-white/[0.04] disabled:opacity-80"
              >
                <Avatar name={name} hue={f.avatar_hue ?? 280} size={44} src={f.avatar_url ?? undefined} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{name}</span>
                  {f.username && <span className="block truncate text-xs text-muted">@{f.username}</span>}
                </span>
                <span
                  aria-hidden
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                    on ? "border-accent bg-accent text-accent-ink" : "border-white/25"
                  }`}
                >
                  {on && <Check size={14} strokeWidth={3} />}
                </span>
              </button>
            );
          })
        )}
      </div>
    </BottomSheet>
  );
}
