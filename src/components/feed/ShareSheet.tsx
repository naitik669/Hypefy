"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, CircleFadingPlus, Link2, Loader2, Search, Share2, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { one } from "@/lib/supabase/typed";
import { GhostShareIcon } from "@/components/ui/GhostShareIcon";
import { GhostShareFlow } from "@/components/ghost/GhostShareFlow";
import { NO_GHOST, ghostLeft, toGhostStatus, type GhostStatus } from "@/lib/ghost-share";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Avatar } from "@/components/ui/Avatar";
import { ShareIcon } from "@/components/ui/ShareIcon";
import { useToast } from "@/components/ui/ToastProvider";
import { CommentIcon } from "@/components/ui/CommentIcon";
import { sendAndForget } from "@hypefy/core/send-and-forget";
import { shareMetadata, withFiller, type Target } from "@hypefy/core/share-targets";
import { shareReport } from "@hypefy/core/share-report";

// Moved to @hypefy/core/share-targets; re-exported so importers did not change.
export { shareMetadata, withFiller, type Target };

/** What is being sent, for the preview under the title. */
type Preview = { thumb: string | null; caption: string | null; username: string | null };

/**
 * The height of the bottom of the sheet, in both of its states: the row of
 * options, and sending. One number, so switching between them cannot move
 * anything above.
 */
const FOOT = "h-[82px]";

/**
 * Send to.
 *
 * Laid out as faces, not rows. Picking who gets something is recognising
 * people, and a face is recognised at a glance where a row of names and
 * handles has to be read — so it is three across and large, on a sheet that
 * opens most of the way up, with what you are sending named at the top.
 *
 * The bottom of the sheet is one of two things, never both. With nobody
 * picked it is everything else you can do with the post, in a row that
 * scrolls. Pick anyone and that row gives way to sending: who it is going to,
 * a line to add, and one button that says how many people it reaches. Two
 * sets of controls on screen at once was what made the old sheet a list of
 * people with a button and a toolbar bolted underneath it.
 */
export function ShareSheet({
  open,
  onClose,
  postId,
  targetType = "post",
  /** All image URLs for the post (enables square picker + index badge) */
  imageUrls,
  /** Which image was visible when share was opened — pre-selects that slot */
  initialImageIdx = 0,
  commentId,
}: {
  open: boolean;
  onClose: () => void;
  postId: string;
  targetType?: "post" | "shot";
  imageUrls?: string[];
  initialImageIdx?: number;
  /**
   * Forwarding one comment on this post or Shot rather than sharing the
   * thing itself. The content still travels — a comment on its own means
   * nothing — but it arrives with the comment named over it.
   *
   * It also narrows the sheet to sending: a link, WhatsApp, a Show or a
   * Ghost Share would all carry the post and silently drop the comment,
   * which is the one thing the sender picked.
   */
  commentId?: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const showToast = useToast();
  const router = useRouter();
  /** Suggested, ranked by real interaction (share_suggestions). */
  const [targets, setTargets] = useState<Target[]>([]);
  /** Everyone you follow or who follows you: searchable, never suggested on its own. */
  const [pool, setPool] = useState<Target[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [copied, setCopied] = useState(false);
  const [addingShow, setAddingShow] = useState(false);
  const [showAdded, setShowAdded] = useState(false);
  const [sendingDm, setSendingDm] = useState(false);
  const [dmDone, setDmDone] = useState(false);
  /**
   * Ghost Share: whether this can be placed in someone's feed by this
   * person, and how many they have left this week. Asked when the sheet
   * opens; the tile is not drawn until the answer says it applies (never on
   * your own Shot or post).
   */
  const [ghost, setGhost] = useState<GhostStatus>(NO_GHOST);
  const [ghostOpen, setGhostOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void supabase.rpc("ghost_share_status", { p_kind: targetType, p_content_id: postId }).then(({ data }) => {
      if (live) setGhost(toGhostStatus(data));
    });
    return () => {
      live = false;
    };
  }, [open, supabase, targetType, postId]);
  /**
   * Choosing which photo goes to your Show.
   *
   * A step of its own now, reached only from Add to Show on a post with more
   * than one photo. It used to be the first thing on the sheet for every
   * multi-photo post — a large picture you had to scroll past to reach the
   * people you had opened the sheet to send it to.
   */
  const [picking, setPicking] = useState(false);

  const [selectedIdx, setSelectedIdx] = useState(initialImageIdx);
  const imgSwipeStartX = useRef(0);

  useEffect(() => {
    if (open) setSelectedIdx(initialImageIdx);
  }, [open, initialImageIdx]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setSent(new Set());
      setNote("");
      setPicking(false);
    }
  }, [open]);

  /* --- Who to send to ---------------------------------------------------- */
  // Ranked in the database by how much you actually interact: hypes,
  // comments, saves, rehypes and chats both ways, what you have shared with
  // them before, your close friends, and group chats by how active they are.
  // Someone you merely follow is not suggested; they are found by searching.
  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoading(true);
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { if (live) setLoading(false); return; }

      const [suggested, followingRes, followerRes] = await Promise.all([
        supabase.rpc("share_suggestions", { p_limit: 40 }),
        supabase.from("follows").select("following_id").eq("follower_id", user.id).limit(150),
        supabase.from("follows").select("follower_id").eq("following_id", user.id).limit(150),
      ]);

      const ranked: Target[] = (suggested.data ?? []).map((r) => ({
        key: `${r.kind === "group" ? "g" : "u"}:${r.id}`,
        kind: r.kind === "group" ? "group" : "person",
        id: r.id,
        name: r.name ?? r.username ?? (r.kind === "group" ? "Group" : "User"),
        username: r.username,
        avatar_hue: r.avatar_hue,
        avatar_url: r.avatar_url,
        members: r.members,
      }));

      // Mutuals first, then the rest: the order filler appears in when the
      // suggestions are thin. Search does not care about order.
      const following = new Set((followingRes.data ?? []).map((r) => r.following_id as string));
      const followers = new Set((followerRes.data ?? []).map((r) => r.follower_id as string));
      const ids = [...new Set([...following, ...followers])].filter((id) => id !== user.id);
      let people: Target[] = [];
      if (ids.length) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, display_name, username, avatar_hue, avatar_url")
          .in("id", ids)
          .eq("profile_completed", true)
          .limit(200);
        const mutual = (id: string) => following.has(id) && followers.has(id);
        people = (profiles ?? [])
          .slice()
          .sort((a, b) => Number(mutual(b.id)) - Number(mutual(a.id)))
          .map((p) => ({
            key: `u:${p.id}`,
            kind: "person" as const,
            id: p.id,
            name: p.display_name ?? p.username ?? "User",
            username: p.username,
            avatar_hue: p.avatar_hue,
            avatar_url: p.avatar_url,
          }));
      }
      if (!live) return;
      setTargets(ranked);
      setPool(people);
      setLoading(false);
    })();
    return () => {
      live = false;
    };
  }, [open, supabase]);

  /* --- What is being sent ------------------------------------------------ */
  useEffect(() => {
    if (!open) return;
    let live = true;
    (async () => {
      if (targetType === "shot") {
        const { data } = await supabase
          .from("shots")
          .select("caption, poster_url, profiles!shots_user_id_fkey(username)")
          .eq("id", postId)
          .maybeSingle();
        if (!live || !data) return;
        const author = one(data.profiles as { username: string | null } | { username: string | null }[] | null);
        setPreview({ thumb: data.poster_url ?? null, caption: data.caption ?? null, username: author?.username ?? null });
        return;
      }
      const { data } = await supabase
        .from("posts")
        .select("caption, body, image_url, image_urls, profiles!posts_user_id_fkey(username)")
        .eq("id", postId)
        .maybeSingle();
      if (!live || !data) return;
      const author = one(data.profiles as { username: string | null } | { username: string | null }[] | null);
      const urls = (data.image_urls as string[] | null) ?? [];
      setPreview({
        thumb: imageUrls?.[initialImageIdx] ?? urls[0] ?? data.image_url ?? null,
        caption: data.caption ?? data.body ?? null,
        username: author?.username ?? null,
      });
    })();
    return () => {
      live = false;
    };
  }, [open, postId, targetType, supabase, imageUrls, initialImageIdx]);

  const q = query.trim().toLowerCase();
  /** Everyone you could send to, suggestions first, each once. */
  const everyone: Target[] = [...targets, ...pool.filter((p) => !targets.some((t) => t.key === p.key))];
  /**
   * Searching reaches everyone you follow; not searching shows the
   * suggestions.
   *
   * Whoever is already picked stays at the front of a search, because a
   * search they do not match hid them: the faces vanished, the count in the
   * button did not, and the only way to see who was still on the list was to
   * clear what you had typed.
   */
  const filtered: Target[] = q
    ? [
        ...everyone.filter((t) => sent.has(t.key)),
        ...everyone.filter(
          (t) =>
            !sent.has(t.key) &&
            (t.name.toLowerCase().includes(q) || (t.username ?? "").toLowerCase().includes(q)),
        ),
      ]
    : withFiller(targets, pool);

  function toggleSend(id: string) {
    setSent((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const path = targetType === "shot" ? `/shots/${postId}` : `/p/${postId}`;
  const postUrl = typeof window !== "undefined"
    ? `${window.location.origin}${path}`
    : `https://app.hypefy.chat${path}`;

  /*
   * Where a share actually went.
   *
   * posts.share_count has only ever counted DM sends — bump_share_count()
   * fires on a messages insert — so copying a link, using the system sheet
   * and sending to WhatsApp all counted as nothing, and the number called
   * "shares" meant "times someone sent this in a Hypefy DM".
   *
   * Fire and forget: a share has already happened by the time this runs,
   * and failing to record it must not make the share look like it failed.
   */
  function noteShare(destination: "copy" | "native" | "whatsapp" | "show" | "dm") {
    sendAndForget(supabase.rpc("record_share", {
      p_target_type: targetType,
      p_target_id: postId,
      p_destination: destination,
    }));
  }

  async function copyLink() {
    try { await navigator.clipboard.writeText(postUrl); } catch {}
    noteShare("copy");
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  /** The phone's own share sheet, where there is one; the link otherwise. */
  async function shareElsewhere() {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ url: postUrl });
        noteShare("native");
      } catch {
        /* dismissed — and a dismissed sheet is not a share */
      }
      return;
    }
    await copyLink();
  }

  /**
   * Share post/shot to the user's Show (24-hour story).
   * Uses the currently selected image slot as the thumbnail/embed frame.
   */
  async function shareToShow() {
    if (addingShow || showAdded) return;
    setAddingShow(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      if (targetType === "shot") {
        const { data } = await supabase.from("shots").select("media_url").eq("id", postId).maybeSingle();
        const mediaUrl = data?.media_url ?? null;
        if (!mediaUrl) return;
        await supabase.from("shows").insert({ user_id: user.id, media_url: mediaUrl });
      } else {
        const mediaUrl = imageUrls?.[selectedIdx] ?? imageUrls?.[0] ?? null;

        const resolvedUrl = mediaUrl ?? await (async () => {
          const { data } = await supabase
            .from("posts")
            .select("image_url, image_urls")
            .eq("id", postId)
            .maybeSingle();
          return (data?.image_urls as string[] | null)?.[selectedIdx]
            ?? (data?.image_urls as string[] | null)?.[0]
            ?? data?.image_url
            ?? null;
        })();

        // shows.media_url is NOT NULL — a text-only post has nothing to show.
        if (!resolvedUrl) { showToast("That post has no image to share."); return; }

        const { error } = await supabase.from("shows").insert({
          user_id: user.id,
          media_url: resolvedUrl,
          linked_post_id: postId,
        });
        if (error) {
          // linked_post_id may predate the column; retry without it.
          const { error: fallbackErr } = await supabase
            .from("shows").insert({ user_id: user.id, media_url: resolvedUrl });
          if (fallbackErr) { showToast("Couldn't add to your Show."); return; }
        }
      }

      // Past every early return above, so this is the point the Show
      // actually gained the post rather than the point we tried.
      noteShare("show");
      setShowAdded(true);
      setTimeout(() => { setShowAdded(false); onClose(); }, 1100);
    } finally {
      setAddingShow(false);
    }
  }

  /** Straight to the Show — unless there is a photo to choose first. */
  function addToShow() {
    if (targetType === "post" && (imageUrls?.length ?? 0) > 1) {
      setPicking(true);
      return;
    }
    void shareToShow();
  }

  /** Where one share landed: the conversation it reached, or nothing. */
  type SendResult = { target: Target; conversationId: string | null };

  /**
   * Send to exactly these, and say what happened to each.
   *
   * Takes the keys rather than reading `sent`, so the same path serves the
   * send and a Try again from the toast — by then the sheet has closed and
   * the selection has been cleared.
   */
  async function sendTo(keys: string[]): Promise<SendResult[]> {
    const message = note.trim();
    const metadata = shareMetadata(targetType, imageUrls?.length ?? 0, selectedIdx);
    const chosen = keys
      .map((key) => everyone.find((x) => x.key === key))
      .filter((t): t is Target => Boolean(t));
    return Promise.all(
      chosen.map(async (t) => {
        // A group is already a conversation; a person needs theirs found or made.
        let convId: string | null = t.kind === "group" ? t.id : null;
        if (!convId) {
          const { data, error } = await supabase.rpc("get_or_create_dm", { p_other: t.id });
          if (error || !data) return { target: t, conversationId: null };
          convId = data as string;
        }
        const { error: sendErr } = targetType === "shot"
          ? await supabase.rpc("send_message", {
              p_conversation_id: convId, p_body: undefined, p_kind: "shot",
              p_post_id: undefined, p_shot_id: postId, p_reply_to_id: undefined,
              p_comment_id: commentId,
            })
          : await supabase.rpc("send_message", {
              p_conversation_id: convId, p_body: undefined, p_kind: "post",
              p_post_id: postId, p_reply_to_id: undefined, p_metadata: metadata,
              p_comment_id: commentId,
            });
        if (sendErr) return { target: t, conversationId: null };
        // Counted per conversation it reached, and only once the send
        // succeeded — the existing share_count trigger fires on the
        // message row, so this and that agree about what happened.
        noteShare("dm");
        // What you wrote goes after the post, as its own message — the way it
        // reads in the chat: the thing, then what you said about it.
        if (message) {
          await supabase.rpc("send_message", {
            p_conversation_id: convId, p_body: message, p_kind: "text",
            p_post_id: undefined, p_reply_to_id: undefined,
          });
        }
        return { target: t, conversationId: convId };
      }),
    );
  }

  /**
   * What the send is told to you, after the sheet has gone.
   *
   * Nothing is reported inside the sheet any more. Sending is over the moment
   * you press the button, so holding the sheet open to say so left the thing
   * you had just sent on screen with a row of ticks on it, and a failure
   * stranded you on a sheet whose only remaining move was to close it
   * yourself. It closes either way, and the toast carries the outcome and the
   * one thing you would do next: open the chat, or try the ones that missed.
   */
  function report(results: SendResult[]) {
    const said = shareReport(results.map((r) => ({ name: r.target.name, conversationId: r.conversationId })));
    if (!said) return;
    const one = said.offer === "chat" ? results.find((r) => r.conversationId) : undefined;
    const missed = results.filter((r) => !r.conversationId);
    const face = one?.target ?? (missed.length === 1 ? missed[0].target : undefined);
    showToast(said.text, said.kind, {
      label: said.label,
      variant: "offer",
      detail: said.detail,
      thumb: face ? { src: face.avatar_url, name: face.name, hue: face.avatar_hue } : undefined,
      onClick: () => {
        if (said.offer === "retry") {
          void sendTo(missed.map((r) => r.target.key)).then(report);
          return;
        }
        router.push(said.conversationId ? `/messages/${said.conversationId}` : "/messages");
      },
    });
  }

  async function sendToSelected() {
    if (sendingDm || sent.size === 0) return;
    setSendingDm(true);
    const results = await sendTo([...sent]);
    setSendingDm(false);
    // The tick, then the sheet goes and the toast takes over.
    setDmDone(true);
    setTimeout(() => {
      setDmDone(false);
      setSent(new Set());
      setNote("");
      onClose();
      report(results);
    }, 520);
  }

  /* --- The photo step ----------------------------------------------------- */
  const imgs = imageUrls ?? [];
  const safeIdx = Math.max(0, Math.min(selectedIdx, imgs.length - 1));
  const currentUrl = imgs[safeIdx] ?? null;
  function prevImg() { setSelectedIdx((i) => Math.max(i - 1, 0)); }
  function nextImg() { setSelectedIdx((i) => Math.min(i + 1, imgs.length - 1)); }

  // From everyone, so a search result stays picked after the search is cleared.
  const picked = everyone.filter((t) => sent.has(t.key));
  const pickedNames = picked.map((t) => t.name);

  /* --- Footer: everything else, or sending ------------------------------- */
  const footer = picking ? (
    <div className="flex gap-2">
      <button
        type="button"
        onClick={() => setPicking(false)}
        className="flex h-11 items-center gap-1.5 rounded-2xl bg-surface px-4 text-sm font-semibold text-muted"
      >
        <ArrowLeft size={16} /> Back
      </button>
      <button
        type="button"
        onClick={() => void shareToShow()}
        disabled={addingShow}
        className="flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-accent text-sm font-extrabold text-accent-ink transition-transform active:scale-[0.99] disabled:opacity-60"
      >
        {addingShow ? <Loader2 size={16} className="animate-spin" /> : showAdded ? <Check size={16} /> : null}
        {showAdded ? "Added to your Show" : "Add this one to your Show"}
      </button>
    </div>
  ) : sent.size > 0 || commentId ? (
    // The same height as the row of options it replaces, so picking someone
    // changes what is at the bottom and not where the bottom is. The first
    // version stacked names, a message box and a full-width button — twice
    // the height of the options — and the whole grid jumped when it arrived.
    <div key="send" className={`${FOOT} animate-fade-swap flex flex-col justify-center gap-2`}>
      <div className="flex h-6 items-center gap-2">
        <div className="flex">
          {picked.slice(0, 3).map((f, i) => (
            <span
              key={f.key}
              className="rounded-[9px] ring-2 ring-elevated"
              style={{ marginLeft: i === 0 ? 0 : -6 }}
            >
              <Avatar
                name={f.name}
                hue={f.avatar_hue ?? 280}
                size={24}
                src={f.avatar_url ?? undefined}
                className="rounded-[8px]"
              />
            </span>
          ))}
        </div>
        <p className="min-w-0 flex-1 truncate text-[13px] text-muted">
          {pickedNames.length === 0 ? (
            "Choose who to forward it to"
          ) : (
            <>
              <span className="font-semibold text-foreground">
                {pickedNames.slice(0, 2).join(", ")}
              </span>
              {pickedNames.length > 2 && ` and ${pickedNames.length - 2} more`}
            </>
          )}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Add a message…"
          maxLength={500}
          className="h-11 min-w-0 flex-1 rounded-2xl bg-surface px-3.5 text-sm outline-none placeholder:text-faint"
        />
        {/* The mark for passing something on, and how many it is going to.
            It used to read "Send to 2" to a screen reader and show a bare
            arrow to everyone else, so the number — the one thing you check
            before pressing it — was the only part not on the button. The
            words stay as the label; the digit is now beside the icon. */}
        <button
          type="button"
          onClick={() => void sendToSelected()}
          disabled={sendingDm || sent.size === 0}
          aria-label={commentId ? `Forward to ${sent.size}` : `Send to ${sent.size}`}
          className="flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-[22px] bg-accent px-3.5 text-accent-ink transition-transform active:scale-[0.94] disabled:opacity-60"
        >
          {sendingDm ? (
            <Loader2 size={18} className="animate-spin" />
          ) : dmDone ? (
            <Check size={19} strokeWidth={3} />
          ) : (
            <>
              <ShareIcon size={18} weight="fill" />
              <span aria-hidden className="text-sm font-extrabold tabular-nums">
                {sent.size}
              </span>
            </>
          )}
        </button>
      </div>
    </div>
  ) : (
    <div key="actions" className={`${FOOT} animate-fade-swap no-scrollbar -mx-5 flex items-start gap-3 overflow-x-auto px-5`}>
      {/* First, because it is the one thing here that is not "send it
          somewhere": it puts this in one person's feed and tells them
          nothing. The number is how many are left this week. */}
      {ghost.can && (
        <span className="relative shrink-0" data-ghost-tile>
          <Action label="Ghost Share" onClick={() => setGhostOpen(true)} tint="bg-accent/10 text-accent">
            <GhostShareIcon size={21} />
          </Action>
          <span
            aria-label={`${ghostLeft(ghost)} left this week`}
            className="pointer-events-none absolute right-1 top-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-black text-accent-ink ring-2 ring-elevated"
          >
            {ghostLeft(ghost)}
          </span>
        </span>
      )}
      <Action label={copied ? "Copied" : "Copy link"} done={copied} onClick={() => void copyLink()}>
        {copied ? <Check size={19} /> : <Link2 size={19} />}
      </Action>
      <Action
        label={showAdded ? "Added" : "Add to Show"}
        done={showAdded}
        onClick={addToShow}
      >
        {addingShow ? (
          <Loader2 size={19} className="animate-spin" />
        ) : showAdded ? (
          <Check size={19} />
        ) : (
          <CircleFadingPlus size={19} />
        )}
      </Action>
      <Action
        label="WhatsApp"
        onClick={() => {
          noteShare("whatsapp");
          window.open(`https://wa.me/?text=${encodeURIComponent(postUrl)}`, "_blank", "noopener");
        }}
        tint="bg-[#1f3b27] text-[#4ade80]"
      >
        <CommentIcon size={19} />
      </Action>
      <Action label="More" onClick={() => void shareElsewhere()}>
        <Share2 size={19} />
      </Action>
    </div>
  );

  return (
    <>
    {ghostOpen && (
      <GhostShareFlow
        kind={targetType}
        contentId={postId}
        status={ghost}
        onClose={() => setGhostOpen(false)}
        onPlaced={() => setGhost((g) => ({ ...g, used: g.used + 1 }))}
      />
    )}
    <BottomSheet open={open} onClose={onClose} title={commentId ? "Forward to" : "Send to"} size="tall" footer={footer}>
      {picking ? (
        <div className="pb-2">
          <p className="mb-3 text-center text-[13px] text-muted">
            Which photo goes to your Show?
          </p>
          <div
            className="relative mx-auto aspect-square w-full max-w-[220px] overflow-hidden rounded-2xl bg-surface"
            onTouchStart={(e) => { imgSwipeStartX.current = e.touches[0].clientX; }}
            onTouchEnd={(e) => {
              const dx = imgSwipeStartX.current - e.changedTouches[0].clientX;
              if (Math.abs(dx) >= 28) {
                if (dx > 0) nextImg();
                else prevImg();
              }
            }}
          >
            {currentUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={currentUrl} alt="Photo for your Show" className="h-full w-full object-cover" />
            )}
            <span className="absolute right-2 top-2 rounded-lg bg-black/60 px-2 py-0.5 text-xs font-bold text-white">
              {safeIdx + 1}/{imgs.length}
            </span>
            {safeIdx > 0 && (
              <button
                type="button"
                onClick={prevImg}
                aria-label="Previous photo"
                className="absolute inset-y-0 left-0 flex w-10 items-center justify-center bg-gradient-to-r from-black/30 to-transparent"
              >
                <ChevronLeft size={18} className="text-white drop-shadow" />
              </button>
            )}
            {safeIdx < imgs.length - 1 && (
              <button
                type="button"
                onClick={nextImg}
                aria-label="Next photo"
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center bg-gradient-to-l from-black/30 to-transparent"
              >
                <ChevronRight size={18} className="text-white drop-shadow" />
              </button>
            )}
          </div>
          <div className="mt-3 flex justify-center gap-1.5">
            {imgs.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setSelectedIdx(i)}
                aria-label={`Photo ${i + 1}`}
                className={`h-1.5 rounded-full transition-all duration-200 ${
                  i === safeIdx ? "w-4 bg-accent" : "w-1.5 bg-foreground/20"
                }`}
              />
            ))}
          </div>
        </div>
      ) : (
        <>
          {/* What is being sent. */}
          <div className="mb-3 flex items-center gap-3 rounded-2xl bg-white/[0.04] p-2">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[11px] bg-surface text-[13px] font-extrabold text-muted">
              {preview?.thumb ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img loading="lazy" decoding="async" src={preview.thumb} alt="" className="h-full w-full object-cover" />
              ) : (
                "Aa"
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold">
                {preview?.caption?.trim() || (targetType === "shot" ? "A Shot" : "A post")}
              </p>
              <p className="truncate text-[11.5px] text-muted">
                {preview?.username ? `@${preview.username} · ` : ""}
                {targetType === "shot" ? "Shot" : "Post"}
              </p>
            </div>
          </div>

          <div className="mb-3 flex h-10 items-center gap-2 rounded-2xl bg-surface px-3">
            <Search size={15} className="shrink-0 text-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
            />
          </div>

          {loading ? (
            <div className="grid grid-cols-3 gap-x-2 gap-y-5 pb-2 pt-1">
              {Array.from({ length: 9 }).map((_, i) => (
                <div key={i} className="flex flex-col items-center gap-2">
                  <div className="skeleton h-[76px] w-[76px] rounded-[30%]" />
                  <div className="skeleton h-3 w-14 rounded" />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-6 text-center text-sm text-faint">
              {everyone.length === 0
                ? "Follow people or interact with posts to build your circle."
                : "Nobody by that name."}
            </p>
          ) : (
            <div className="grid grid-cols-3 gap-x-2 gap-y-5 pb-2 pt-1">
              {filtered.map((f, i) => {
                const selected = sent.has(f.key);
                // Where the people you interact with end and people you only
                // follow begin, shown only while the suggestions are thin.
                const startsFiller = !q && f.filler && !filtered[i - 1]?.filler;
                return (
                  <div key={f.key} className="contents">
                    {startsFiller && (
                      <p className="col-span-3 pt-1 text-[11px] font-semibold text-faint">
                        People you follow
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleSend(f.key)}
                      aria-pressed={selected}
                      aria-label={f.kind === "group" ? `${f.name}, group of ${f.members ?? 0}` : f.name}
                      className="flex min-w-0 flex-col items-center gap-2 transition-transform active:scale-95"
                    >
                      <span
                        className={`relative rounded-[30%] transition-shadow ${
                          selected
                            ? "shadow-[0_0_0_2px_var(--color-elevated),0_0_0_4px_var(--color-accent)]"
                            : ""
                        }`}
                      >
                        <Avatar name={f.name} hue={f.avatar_hue ?? 160} size={76} src={f.avatar_url ?? undefined} />
                        {/* A group says so in the corner, opposite the tick. */}
                        {f.kind === "group" && (
                          <span className="absolute -bottom-1 -left-1 flex h-6 w-6 items-center justify-center rounded-full bg-elevated text-foreground ring-2 ring-elevated">
                            <Users size={13} strokeWidth={2.6} />
                          </span>
                        )}
                        {selected && (
                          <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-accent-ink ring-2 ring-elevated">
                            <Check size={13} strokeWidth={3.4} />
                          </span>
                        )}
                      </span>
                      <span
                        className={`w-full truncate text-center text-[13px] ${
                          sent.size > 0 && !selected ? "text-muted" : "text-foreground"
                        }`}
                      >
                        {f.name}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </BottomSheet>
    </>
  );
}

/** One of the things you can do with a post that is not sending it. */
function Action({
  label,
  onClick,
  done = false,
  tint,
  children,
}: {
  label: string;
  onClick: () => void;
  done?: boolean;
  tint?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-[64px] shrink-0 flex-col items-center gap-1.5 transition-transform active:scale-95"
    >
      <span
        className={`flex h-12 w-12 items-center justify-center rounded-[15px] ${
          done ? "bg-accent/15 text-accent" : tint ?? "bg-surface text-foreground"
        }`}
      >
        {children}
      </span>
      {/* Two lines rather than an ellipsis: "Add to Sh…" is not a label. */}
      <span className="line-clamp-2 w-full text-center text-[11px] leading-tight text-muted">{label}</span>
    </button>
  );
}