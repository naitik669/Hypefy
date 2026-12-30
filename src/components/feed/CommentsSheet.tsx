"use client";

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loader2, Flag, ChevronDown, Trash2, CornerUpLeft, Copy, Check, Pencil, Pin, PinOff, Image as ImageIcon, MoreHorizontal, Forward as SendIcon2, X } from "lucide-react";
import { SendIcon } from "@/components/ui/ShareIcon";
import { createClient } from "@/lib/supabase/client";
import { setCommentPinned, wasEdited } from "@/lib/post-controls";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { HeldCommentMenu, type HeldAction } from "@/components/feed/HeldCommentMenu";
import { CommentStage, P_VAR, TOP_VAR, type StagePost } from "@/components/feed/CommentStage";
import { withReplyName, withoutReplyName } from "@hypefy/core/reply-text";
import { STAGE_REST_PHOTO, STAGE_REST_WORDS } from "@hypefy/core/comment-stage";
import { ShareSheet } from "@/components/feed/ShareSheet";
import { ReportSheet } from "@/components/ui/ReportSheet";
import Link from "next/link";
import { Avatar } from "@/components/ui/Avatar";
import { AvatarFrame } from "@/components/ui/AvatarFrame";
import { VerifiedBadge } from "@/components/ui/VerifiedBadge";
import { ZoomViewer } from "@/components/ui/ZoomViewer";
import { GifPicker } from "@/components/messages/GifPicker";
import { formatCount } from "@/lib/format";
import { rpcErrorText } from "@hypefy/core/rpc-error-text";
import { mediaBody, threadOf as threadOfNodes } from "@/lib/comments";
import {
  useMentionHashtag,
  applySuggestion,
  SuggestionDropdown,
} from "@/components/ui/MentionHashtagPicker";
import { useToast } from "@/components/ui/ToastProvider";
import { scheduleUndoable } from "@/lib/undoable";
import { isCommentPhotoType, uploadCommentPhoto } from "@/lib/comment-photo";
import { RichPostText } from "@/components/ui/RichPostText";
import { ExpandableText } from "@/components/ui/ExpandableText";
import { timeAgoShort } from "@/lib/time";
import { HypeIcon } from "@/components/ui/HypeIcon";
import { releaseMedia } from "@/lib/media-release-client";

/** Comments per round trip. Was unbounded. */
const PAGE = 100;
/** How far a ?comment= deep link will page forward before giving up. */
const FOCUS_MAX_PAGES = 10;

/**
 * Comments.
 *
 * Rebuilt because typing in it was unusable. The cause was structural, not a
 * slow query: the draft text lived in the same component as the list, so
 * every keystroke re-rendered every comment, every avatar and every GIF in
 * the thread. On a thread of any size that is a re-render per character.
 *
 * Three rules hold that fixed, and breaking any one brings the lag back:
 *
 *  1. The composer owns its own text. Nothing above it re-renders while
 *     typing — it reports a finished comment, not a keystroke.
 *  2. Rows are memoised, so a state change touches only the rows that
 *     actually changed. That only works while the handlers passed to them
 *     keep their identity, hence the useCallbacks with no shifting deps.
 *  3. Replies render through the SAME row component as their parents. They
 *     used to be a second, near-identical copy of the markup, which is how
 *     they drifted apart — replies quietly had no delete.
 */

/*
 * `mediaBody` and `threadOf` were defined here and are now in
 * @hypefy/core/comments, because the Expo client needs the same answers.
 * The threading especially is not a formatting detail — it decides whether
 * a reply is ever seen by anyone, and two clients disagreeing about that
 * would show different conversations for the same post.
 *
 * Both are re-exported from this module so every existing importer keeps
 * working unchanged, including tests/comment-photos.test.ts.
 */
export { mediaBody } from "@/lib/comments";

/**
 * This module's own `threadOf`, still typed to this module's `Node`.
 *
 * Core's is generic over anything with an id, a parent and a pinned_at,
 * which is what lets the Expo client pass its own row type. Re-exporting
 * that generic directly changed this module's public type, and
 * tests/comments.test.ts derives its fixture shape from it with
 * `Parameters<typeof threadOf>[0][number]` — so the fixtures stopped
 * compiling. Moving code must not make tests change; the wrapper is how
 * that stays true.
 */
export function threadOf(items: Node[]): { root: Node; replies: Node[] }[] {
  return threadOfNodes(items);
}

/* --- Types ---------------------------------------------------------------- */
/** Where something is on the screen, as a held comment lifts from it. */
type Box = { left: number; top: number; width: number; height: number };
type Profile = {
  display_name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url?: string | null;
  is_verified?: boolean | null;
  is_premium?: boolean | null;
  name_font?: string | null;
  name_glow?: string | null;
  avatar_decoration?: string | null;
};

type Node = {
  id: string;
  user_id: string;
  body: string;
  /** When the words were last changed, for the "edited" mark. */
  updated_at: string | null;
  /** The author of the post put this one at the top. */
  pinned_at: string | null;
  /** A photo posted with the comment (0087), separate from the body. */
  image_url: string | null;
  created_at: string;
  parent_id: string | null;
  hyped: boolean;
  hypeCount: number;
  reported: boolean;
  profiles: Profile | null;
};

/* --- Main component ------------------------------------------------------- */
export function CommentsSheet({
  open,
  onClose,
  postId,
  postOwnerId,
  currentUserId,
  onCountChange,
  targetType = "post",
  focusCommentId = null,
  reportTop,
  dim,
  beside,
  stage,
}: {
  open: boolean;
  onClose: () => void;
  postId: string;
  postOwnerId: string;
  currentUserId: string;
  onCountChange?: (count: number) => void;
  /** Whether comments belong to a post (default) or a shot/reel. */
  targetType?: "post" | "shot";
  /**
   * A CSS custom property to point at this sheet's top edge while it is open,
   * so what is behind it can make room. Only the Shots viewer asks for this;
   * a post's comments still open over the page, which is right — there the
   * thing behind is a page you can scroll back to, not a video you are in.
   */
  reportTop?: string;
  /** False where the thing behind the sheet is meant to stay watchable. */
  dim?: boolean;
  /** Desktop Shots: open beside the clip rather than over it (BottomSheet). */
  beside?: boolean;
  /**
   * The post these comments are about, shown above the sheet and shrinking
   * into its header as the sheet is pulled up (his notes 3 and 7).
   *
   * The feed passes it; Shots do not — there the clip itself is already
   * above the sheet and makes its own room (ReelsFeed's reportTop).
   */
  stage?: StagePost | null;
  /**
   * A specific comment to land on, from ?comment= in the URL. A "replied to
   * your comment" notification had nowhere to point before this — a comment
   * was not a place.
   */
  focusCommentId?: string | null;
}) {
  const supabase = useMemo(() => createClient(), []);
  const showToast = useToast();

  const [items, setItems] = useState<Node[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [more, setMore] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  /**
   * The first page could not be read.
   *
   * Found by the Home audit: a refused read left the list empty and the
   * count at nought, so the sheet said "Comments · 0" and "Quiet so far" on
   * a post with hundreds of them. Being told a post has no comments is a
   * claim about the post; "that did not load" is a claim about the network,
   * and only one of them was true.
   */
  const [failed, setFailed] = useState(false);
  /** Bumped by Try again, which is what the load effect watches. */
  const [attempt, setAttempt] = useState(0);
  /** created_at of the newest row loaded — the keyset cursor. */
  const cursor = useRef<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [replyTo, setReplyTo] = useState<{
    id: string;
    username: string;
  } | null>(null);
  const [reportTarget, setReportTarget] = useState<string | null>(null);
  const [zoomSrc, setZoomSrc] = useState<string | null>(null);
  /**
   * The held comment, if one is held, and where it was in the thread.
   *
   * The box matters: the comment lifts exactly where it stands and its
   * options open against it (his note 8). It used to fly to the middle of
   * the screen, so every hold moved the thing being held.
   */
  const [actionOn, setActionOn] = useState<{ node: Node; threadId: string; box: Box } | null>(null);
  /**
   * The comment you just left, which arrives washed in lime and melts back
   * into the thread over a few seconds (his note 4).
   */
  const [fresh, setFresh] = useState<string | null>(null);
  /** The comment being forwarded to someone, if any. */
  const [forwarding, setForwarding] = useState<string | null>(null);

  const threads = useMemo(() => threadOf(items), [items]);

  /* --- Load ------------------------------------------------------------- */
  /**
   * One page of comments, oldest first.
   *
   * The old query was unbounded — every comment on a post, in one round trip,
   * into a drag-to-dismiss sheet. Paging forward from oldest is the ordering
   * that makes threading survive it: a reply is always newer than the comment
   * it answers, so by the time a reply arrives its whole ancestor chain is
   * already loaded and rootOf can resolve it.
   */
  const fetchPage = useCallback(
    async (after: string | null): Promise<Node[] | null> => {
      let q = supabase
        .from("comments")
        .select(
          "id, user_id, body, image_url, created_at, updated_at, pinned_at, parent_id, hype_count, profiles(display_name, username, avatar_hue, avatar_url, is_verified, is_premium, name_font, name_glow, avatar_decoration)"
        )
        .eq(targetType === "shot" ? "shot_id" : "post_id", postId)
        .is("deleted_at", null)
        .order("created_at", { ascending: true })
        .limit(PAGE);
      if (after) q = q.gt("created_at", after);

      const { data, error } = await q;
      if (error) return null;
      const rows = data ?? [];

      // Which of these the viewer has already hyped. Kept as a second query
      // because the star has to be right on open — an empty star on a comment
      // you hyped makes the next tap un-hype it, which looks like the button
      // is broken.
      let hyped = new Set<string>();
      if (currentUserId && rows.length > 0) {
        const { data: hypeRows } = await supabase
          .from("hypes")
          .select("target_id")
          .eq("user_id", currentUserId)
          .eq("target_type", "comment")
          .in(
            "target_id",
            rows.map((c: { id: string }) => c.id)
          );
        hyped = new Set(
          (hypeRows ?? []).map((h: { target_id: string }) => h.target_id)
        );
      }

      return rows.map((c: Record<string, unknown>) => ({
        id: c.id as string,
        user_id: c.user_id as string,
        body: c.body as string,
        image_url: (c.image_url as string | null) ?? null,
        created_at: c.created_at as string,
        updated_at: (c.updated_at as string | null) ?? null,
        pinned_at: (c.pinned_at as string | null) ?? null,
        parent_id: (c.parent_id as string | null) ?? null,
        hyped: hyped.has(c.id as string),
        hypeCount: (c.hype_count as number) ?? 0,
        reported: false,
        profiles: Array.isArray(c.profiles)
          ? ((c.profiles[0] as Profile) ?? null)
          : ((c.profiles as Profile) ?? null),
      }));
    },
    [supabase, targetType, postId, currentUserId]
  );

  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoading(true);
    setItems([]);
    setMore(false);
    setFailed(false);
    cursor.current = null;

    (async () => {
      // The real total, so the header and the parent's badge stay honest now
      // that the list is only a page of it.
      void supabase
        .from("comments")
        .select("id", { count: "exact", head: true })
        .eq(targetType === "shot" ? "shot_id" : "post_id", postId)
        .is("deleted_at", null)
        .then(({ count }) => {
          if (live) setTotal(count ?? null);
        });

      const collected: Node[] = [];
      let broke = false;
      // Keep paging while a deep link is asking for a comment we haven't
      // reached yet. Capped, because "keep fetching until you find it" on a
      // thread that no longer contains it is an unbounded loop.
      for (let page = 0; page < (focusCommentId ? FOCUS_MAX_PAGES : 1); page++) {
        const rows = await fetchPage(cursor.current);
        if (!live) return;
        if (!rows) {
          broke = true;
          break;
        }
        collected.push(...rows);
        cursor.current = rows[rows.length - 1]?.created_at ?? cursor.current;
        if (rows.length < PAGE) break;
        setMore(true);
        if (!focusCommentId || collected.some((c) => c.id === focusCommentId)) break;
      }

      if (!live) return;
      setItems(collected);
      setMore(collected.length > 0 && collected.length % PAGE === 0);
      // Only when nothing at all arrived: a second page that failed leaves
      // what did arrive on the screen, where it belongs.
      setFailed(broke && collected.length === 0);
      setLoading(false);
    })();

    return () => {
      live = false;
    };
  }, [open, postId, targetType, focusCommentId, fetchPage, supabase, attempt]);

  // A linked reply sits inside a collapsed thread, so open it — otherwise the
  // deep link lands on a "3 replies" button with the reply still hidden.
  useEffect(() => {
    if (!focusCommentId) return;
    const thread = threads.find((t) =>
      t.replies.some((r) => r.id === focusCommentId)
    );
    if (thread) setExpanded((prev) => new Set(prev).add(thread.root.id));
  }, [focusCommentId, threads]);

  const loadMore = useCallback(async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    const rows = await fetchPage(cursor.current);
    setLoadingMore(false);
    if (!rows) return;
    cursor.current = rows[rows.length - 1]?.created_at ?? cursor.current;
    setItems((prev) => [...prev, ...rows]);
    if (rows.length < PAGE) setMore(false);
  }, [fetchPage, loadingMore]);

  useEffect(() => {
    if (!open) {
      setReplyTo(null);
      setActionOn(null);
    }
  }, [open]);

  // Keep the parent's badge honest — replies count too. Reports the real
  // total rather than what happens to be loaded, or opening a long thread
  // would make the badge shrink.
  useEffect(() => {
    /*
     * Nothing is reported until something is known. With no count back and
     * nothing loaded there is nothing to say, and saying "0" there is the
     * audit's bug at its root: the card under the post read "0 comments"
     * from the moment the sheet opened — before the read had answered, and
     * for good if it failed. A post whose comments are all gone still
     * reports 0, because the count query says so.
     */
    if (total === null && items.length === 0) return;
    if (failed && total === null) return;
    // Closed too, once counted: Undo can be tapped after the sheet has gone.
    if (open || total !== null) onCountChange?.(total ?? items.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length, total, open, failed]);

  /* --- Mutations -------------------------------------------------------- */
  /** Replace one node, leaving every other object identity untouched. */
  const patch = useCallback((id: string, fn: (n: Node) => Node) => {
    setItems((prev) => prev.map((n) => (n.id === id ? fn(n) : n)));
  }, []);

  const hype = useCallback(
    async (node: Node) => {
      if (!currentUserId) return;
      const flip = (n: Node) => ({
        ...n,
        hyped: !n.hyped,
        hypeCount: n.hypeCount + (n.hyped ? -1 : 1),
      });
      patch(node.id, flip);
      const { error } = await supabase.rpc("toggle_hype", {
        p_target_type: "comment",
        p_target_id: node.id,
        p_owner_id: undefined,
      });
      if (error) {
        patch(node.id, flip); // undo
        showToast(error.message ?? "Couldn't hype that comment.");
      }
    },
    [currentUserId, patch, supabase, showToast]
  );

  /** One comment more or fewer, in the header and (through it) the card's badge. */
  const move = useCallback((by: number) => setTotal((t) => (t === null ? t : Math.max(0, t + by))), []);

  const remove = useCallback(
    (id: string) => {
      // Snapshot first: the comment and anything hanging off it leave the
      // list immediately, and putting them back has to be exact — including
      // where in the order they were.
      let restore: Node[] = [];
      setItems((prev) => {
        restore = prev;
        return prev.filter((n) => n.id !== id && n.parent_id !== id);
      });
      move(-1);

      const cancel = scheduleUndoable(async () => {
        // Through delete_comment (0134) rather than writing the column: the
        // table's own rule is "your own comment only", and the author of the
        // post may take a comment off it too. The function answers whether
        // anything changed, so a refusal cannot arrive looking like success
        // the way a zero-row update did.
        const { data, error } = await supabase.rpc("delete_comment", { p_id: id });

        if (error || data !== true) {
          showToast(error?.message ?? "Couldn't delete that comment.");
          setItems(restore);
          move(1);
          return;
        }
        // Its photo, if it had one: the row is kept (soft delete), the
        // picture never was meant to be. The server checks the comment is
        // deleted and the caller may have deleted it.
        void releaseMedia({ commentId: id });
      });

      showToast("Comment deleted", "plain", {
        label: "Undo",
        onClick: () => {
          cancel();
          setItems(restore);
          move(1);
        },
      });
    },
    [supabase, showToast, move]
  );

  const toggleReplies = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const startReply = useCallback((id: string, username: string) => {
    setReplyTo({ id, username });
  }, []);

  const report = useCallback(
    (id: string) => {
      if (!currentUserId) return;
      setReportTarget(id);
    },
    [currentUserId]
  );

  const longPress = useCallback(
    (node: Node, threadId: string, box: Box) => setActionOn({ node, threadId, box }),
    []
  );

  const zoom = useCallback((src: string) => setZoomSrc(src), []);

  /* --- Posting ---------------------------------------------------------- */
  /**
   * Returns whether it worked, so the composer knows whether to clear. It
   * used to clear unconditionally, which threw away what you had written on
   * every failure.
   */
  const submit = useCallback(
    async (body: string, imageUrl?: string | null): Promise<boolean> => {
      const parentId = replyTo?.id;
      const { data, error } =
        targetType === "shot"
          ? await supabase.rpc("create_shot_comment", {
              p_shot_id: postId,
              p_body: body,
              p_owner_id: postOwnerId,
              p_parent_id: parentId ?? undefined,
              p_image_url: imageUrl ?? undefined,
            })
          : await supabase.rpc("create_comment", {
              p_post_id: postId,
              p_body: body,
              p_owner_id: postOwnerId,
              p_parent_id: parentId ?? undefined,
              p_image_url: imageUrl ?? undefined,
            });

      if (error || !data) {
        // Postgres already names the cause — a rate limit reads very
        // differently from a dead session. One catch-all sentence made every
        // failure look the same and none of them diagnosable. Only a sentence
        // one of our functions wrote, though: the audit found a comment that
        // failed on a dropped connection answering with "TypeError: Failed to
        // fetch" (rpcErrorText keeps the first and replaces the second).
        showToast(rpcErrorText(error?.message, "Couldn't post that."));
        return false;
      }

      // It was sent, whether or not it can be read back.
      move(1);
      const { data: row } = await supabase
        .from("comments")
        .select(
          "id, user_id, body, image_url, created_at, updated_at, pinned_at, parent_id, hype_count, profiles(display_name, username, avatar_hue, avatar_url, is_verified, is_premium, name_font, name_glow, avatar_decoration)"
        )
        .eq("id", data)
        .single();

      if (row) {
        const r = row as Record<string, unknown>;
        setItems((prev) => [
          ...prev,
          {
            id: r.id as string,
            user_id: r.user_id as string,
            body: r.body as string,
            image_url: (r.image_url as string | null) ?? null,
            created_at: r.created_at as string,
            updated_at: (r.updated_at as string | null) ?? null,
            pinned_at: (r.pinned_at as string | null) ?? null,
            parent_id: (r.parent_id as string | null) ?? null,
            hyped: false,
            hypeCount: 0,
            reported: false,
            profiles: Array.isArray(r.profiles)
              ? ((r.profiles[0] as Profile) ?? null)
              : ((r.profiles as Profile) ?? null),
          },
        ]);
        setFresh(r.id as string);
        if (parentId) setExpanded((prev) => new Set(prev).add(parentId));
      }

      setReplyTo(null);
      return true;
    },
    [replyTo, targetType, postId, postOwnerId, supabase, showToast, move]
  );

  /** The comment being rewritten, and the words so far. */
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const pin = useCallback(
    async (node: Node) => {
      const next = !node.pinned_at;
      const ok = await setCommentPinned(supabase, node.id, next);
      if (!ok) {
        showToast("Couldn't pin that comment.");
        return;
      }
      // One at a time: pinning a second replaces the first.
      setItems((prev) =>
        prev.map((n) =>
          n.id === node.id
            ? { ...n, pinned_at: next ? new Date().toISOString() : null }
            : n.pinned_at
              ? { ...n, pinned_at: null }
              : n,
        ),
      );
      showToast(next ? "Pinned to the top" : "Unpinned");
    },
    [supabase, showToast],
  );

  const saveEdit = useCallback(async () => {
    if (!editing) return;
    const body = editing.text.trim();
    const { id } = editing;
    if (!body) {
      showToast("A comment can't be empty.");
      return;
    }
    setSavingEdit(true);
    const { error } = await supabase.rpc("edit_comment", { p_id: id, p_body: body });
    setSavingEdit(false);
    if (error) {
      showToast("Couldn't save that change.");
      return;
    }
    setItems((prev) =>
      prev.map((n) => (n.id === id ? { ...n, body, updated_at: new Date().toISOString() } : n)),
    );
    setEditing(null);
  }, [editing, supabase, showToast]);

  const actionNode = actionOn?.node;

  /**
   * What you can do to the comment you are holding.
   *
   * Ordered by how often it is wanted, with anything destructive last. The
   * two that depend on who you are:
   *
   *   Pin ...... only the author of the post, since it is their post the
   *              comment would be pinned to.
   *   Delete ... the comment's own author, or the author of the post, who
   *              can now take a comment off their own post instead of
   *              reporting it to us and waiting. They still see Report as
   *              well: taking something off your post and telling us about
   *              it are different acts, and someone may want both.
   */
  const heldActions = useMemo<HeldAction[]>(() => {
    const node = actionOn?.node;
    const threadId = actionOn?.threadId;
    if (!node || !threadId) return [];
    const close = () => setActionOn(null);
    const own = node.user_id === currentUserId;
    const isPostOwner = !!currentUserId && currentUserId === postOwnerId;
    const words = !mediaBody(node.body) && node.body.trim() !== "";
    const out: HeldAction[] = [];

    if (node.profiles?.username) {
      out.push({
        key: "reply",
        icon: CornerUpLeft,
        label: "Reply",
        run: () => {
          startReply(threadId, node.profiles!.username!);
          close();
        },
      });
    }
    out.push({
      key: "forward",
      icon: SendIcon2,
      label: "Forward",
      run: () => {
        setForwarding(node.id);
        close();
      },
    });
    if (words) {
      out.push({
        key: "copy",
        icon: Copy,
        label: "Copy",
        run: () => {
          navigator.clipboard?.writeText(node.body).catch(() => {});
          close();
        },
      });
    }
    if (isPostOwner) {
      out.push({
        key: "pin",
        icon: node.pinned_at ? PinOff : Pin,
        label: node.pinned_at ? "Unpin" : "Pin",
        run: () => {
          void pin(node);
          close();
        },
      });
    }
    if (own && words) {
      out.push({
        key: "edit",
        icon: Pencil,
        label: "Edit",
        run: () => {
          setEditing({ id: node.id, text: node.body });
          close();
        },
      });
    }
    if (!own) {
      out.push({
        key: "report",
        icon: Flag,
        // Not marked dangerous: reporting costs the reader nothing and
        // undoes nothing. Two red tiles side by side would also make the
        // one that really does remove something easy to hit by accident.
        label: "Report",
        run: () => {
          report(node.id);
          close();
        },
      });
    }
    if (own || isPostOwner) {
      out.push({
        key: "delete",
        icon: Trash2,
        label: "Delete",
        danger: true,
        run: () => {
          void remove(node.id);
          close();
        },
      });
    }
    return out;
  }, [actionOn, currentUserId, postOwnerId, startReply, pin, report, remove]);
  /** The author shut this thread: what is here stays, nothing new arrives. */
  const [commentsOff, setCommentsOff] = useState(false);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void supabase
      .from(targetType === "shot" ? "shots" : "posts")
      .select("comments_off")
      .eq("id", postId)
      .maybeSingle()
      .then(({ data }) => {
        if (alive) setCommentsOff(!!(data as { comments_off?: boolean } | null)?.comments_off);
      });
    return () => {
      alive = false;
    };
  }, [open, postId, targetType, supabase]);

  return (
    <>
      {stage && open && <CommentStage post={stage} />}
      <BottomSheet
        open={open}
        onClose={onClose}
        // Half the screen to read in, the top of it when pulled up — a thread
        // is something you settle into, not a menu.
        size="half"
        // With the post standing above it, the sheet rests lower: enough room
        // for a photo and its name row, or for a few lines of words. The
        // numbers are the drawing's, as fractions of the screen it was drawn
        // on (412 x 892): a top edge at 412 for a photo, 250 for words only.
        rest={stage ? (stage.thumb ? STAGE_REST_PHOTO : STAGE_REST_WORDS) : undefined}
        reportTop={stage ? TOP_VAR : reportTop}
        reportProgress={stage ? P_VAR : undefined}
        dim={dim}
        beside={beside}
        footer={
          commentsOff && currentUserId !== postOwnerId ? (
            <p className="px-4 py-3.5 text-center text-xs font-semibold text-muted" data-comments-off>
              Comments are off for this one.
            </p>
          ) : (
            <Composer
              replyTo={replyTo}
              currentUserId={currentUserId}
              onCancelReply={() => setReplyTo(null)}
              onSubmit={submit}
            />
          )
        }
        // No count on a failed read: a number here would be a claim about
        // the post that this sheet is in no position to make.
        title={failed ? "Comments" : `Comments · ${total ?? items.length}`}
      >
        {loading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 size={22} className="animate-spin text-muted" />
          </div>
        ) : failed ? (
          <div className="flex flex-col items-center gap-3 py-8">
            <p className="text-center text-sm text-muted">The comments did not load.</p>
            <button
              type="button"
              data-comments-retry
              onClick={() => setAttempt((n) => n + 1)}
              className="rounded-xl bg-surface px-4 py-2 text-xs font-bold"
            >
              Try again
            </button>
          </div>
        ) : threads.length === 0 ? (
          <p className="py-8 text-center text-sm text-faint">
            Quiet so far. Drop the first take.
          </p>
        ) : (
          // The band the post ends on covers the top of the sheet, so the
          // thread steps out from under it exactly as far as it arrives: 128
          // of band less the 62 that the handle and title take. The note is
          // out here rather than inside the tag because a // comment with an
          // apostrophe in it, inside a JSX opening tag, is what
          // keyboard-reach's scanner chokes on.
          <div
            className="flex flex-col gap-5 pb-3 pt-1"
            style={stage ? { paddingTop: `calc(66px * (1 - var(${P_VAR}, 1)))` } : undefined}
          >
            {threads.map(({ root, replies }) => (
              <Thread
                key={root.id}
                root={root}
                replies={replies}
                open={expanded.has(root.id)}
                onHype={hype}
                onReply={startReply}
                onToggleReplies={toggleReplies}
                onLongPress={longPress}
                onZoom={zoom}
                focusId={focusCommentId}
                freshId={fresh}
                editing={editing}
                onEditChange={(text) => setEditing((e) => (e ? { ...e, text } : e))}
                onEditSave={() => void saveEdit()}
                onEditCancel={() => setEditing(null)}
                savingEdit={savingEdit}
              />
            ))}

            {more && (
              <button
                type="button"
                onClick={() => void loadMore()}
                disabled={loadingMore}
                className="mx-auto flex h-9 items-center gap-2 rounded-pill border border-border px-4 text-xs font-bold text-muted transition-colors hover:text-foreground disabled:opacity-60"
              >
                {loadingMore && <Loader2 size={14} className="animate-spin" />}
                Load more comments
              </button>
            )}
          </div>
        )}

      </BottomSheet>

      {reportTarget && currentUserId && (
        <ReportSheet
          open
          onClose={() => setReportTarget(null)}
          targetType="comment"
          targetId={reportTarget}
          currentUserId={currentUserId}
          onReported={() =>
            patch(reportTarget, (n) => ({ ...n, reported: true }))
          }
        />
      )}

      {zoomSrc && (
        <ZoomViewer src={zoomSrc} onClose={() => setZoomSrc(null)} />
      )}

      {/* The held comment, lifted out of the thread with its actions under
          it. Which actions there are depends on who is holding it: the
          author of the post can pin a comment and take it off their post,
          where someone passing through can only report it. */}
      {actionOn && actionNode && (
        <HeldCommentMenu
          anchor={actionOn.box}
          comment={actionNode}
          onClose={() => setActionOn(null)}
          actions={heldActions}
        />
      )}

      {/* Forwarding sends the post or Shot the comment was left on, with the
          comment named over it — a comment with nothing around it says very
          little about what it was replying to. */}
      {forwarding && (
        <ShareSheet
          open
          onClose={() => setForwarding(null)}
          postId={postId}
          targetType={targetType}
          commentId={forwarding}
        />
      )}
    </>
  );
}

/* --- Composer ------------------------------------------------------------- */
/**
 * Owns the draft.
 *
 * This is the whole performance fix. While this text lived in the sheet,
 * every character re-rendered every comment in the thread; here, a keystroke
 * re-renders one input.
 */
function Composer({
  replyTo,
  currentUserId,
  onCancelReply,
  onSubmit,
}: {
  replyTo: { id: string; username: string } | null;
  currentUserId?: string;
  onCancelReply: () => void;
  onSubmit: (body: string, imageUrl?: string | null) => Promise<boolean>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [cursor, setCursor] = useState(0);
  const [posting, setPosting] = useState(false);
  const [gifOpen, setGifOpen] = useState(false);
  /** Chosen, not yet sent: shown as a thumbnail over the input. */
  const [photo, setPhoto] = useState<{ file: File; preview: string } | null>(null);
  const toast = useToast();
  const { suggestions, reset: resetPicker } = useMentionHashtag(text, cursor);

  // The preview is an object URL; letting them pile up is a leak the length
  // of the session.
  useEffect(() => {
    return () => {
      if (photo) URL.revokeObjectURL(photo.preview);
    };
  }, [photo]);

  function pick(file: File | undefined) {
    if (!file) return;
    if (!isCommentPhotoType(file.type)) {
      toast("That kind of picture isn't supported", "error");
      return;
    }
    setPhoto((prev) => {
      if (prev) URL.revokeObjectURL(prev.preview);
      return { file, preview: URL.createObjectURL(file) };
    });
    setGifOpen(false);
    inputRef.current?.focus();
  }

  function clearPhoto() {
    setPhoto((prev) => {
      if (prev) URL.revokeObjectURL(prev.preview);
      return null;
    });
  }

  /** Whose name was last put in the box, taken out when the reply moves. */
  const namedInBox = useRef<string | null>(null);
  // Starting a reply seeds the mention and focuses, so the next thing typed
  // is the reply itself. Words already typed stay.
  useEffect(() => {
    if (!replyTo) return;
    const before = namedInBox.current;
    namedInBox.current = replyTo.username;
    setText((t) => withReplyName(t, replyTo.username, before));
    const id = setTimeout(() => inputRef.current?.focus(), 60);
    return () => clearTimeout(id);
  }, [replyTo]);

  async function send() {
    const body = text.trim();
    // A photo on its own is a comment; so is text on its own.
    if ((!body && !photo) || posting || !currentUserId) return;
    setPosting(true);

    let imageUrl: string | null = null;
    if (photo) {
      imageUrl = await uploadCommentPhoto(photo.file, currentUserId);
      if (!imageUrl) {
        setPosting(false);
        toast("Couldn't upload that picture", "error");
        return;
      }
    }

    const ok = await onSubmit(body, imageUrl);
    setPosting(false);
    // Only clear on success. Clearing regardless threw away what you wrote
    // every time the post failed, which is exactly when you want it back.
    if (ok) {
      setText("");
      clearPhoto();
    }
  }

  async function sendGif(url: string) {
    if (posting) return;
    setPosting(true);
    const ok = await onSubmit(url);
    setPosting(false);
    // Keep the picker open on failure: closing it meant re-opening and
    // re-finding the same GIF to try again.
    setGifOpen(!ok);
  }

  return (
    // The sheet's footer slot puts this at the floor and gives it its
    // background; here it is only the row itself.
    <div>
      {gifOpen && (
        <div className="mb-2">
          <GifPicker onSelect={sendGif} />
        </div>
      )}

      {replyTo && (
        <div className="mb-2 flex items-center gap-2 text-xs text-muted">
          <CornerUpLeft size={13} className="text-faint" />
          Replying to{" "}
          <span className="font-semibold text-foreground">
            @{replyTo.username}
          </span>
          <button
            type="button"
            onClick={() => {
              onCancelReply();
              setText((t) => withoutReplyName(t, replyTo.username));
            }}
            className="ml-auto text-faint hover:text-muted"
          >
            ×
          </button>
        </div>
      )}

      {/* What you are about to send with it. */}
      {photo && (
        <div className="mb-2 flex items-center gap-2">
          <span className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photo.preview}
              alt="Selected photo"
              className="h-16 w-16 rounded-xl object-cover ring-1 ring-border"
            />
            <button
              type="button"
              onClick={clearPhoto}
              aria-label="Remove photo"
              className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-background text-foreground ring-1 ring-border"
            >
              <X size={12} />
            </button>
          </span>
          <span className="text-xs text-muted">
            Add something to say, or send it on its own.
          </span>
        </div>
      )}

      <div className="flex items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          onChange={(e) => {
            pick(e.target.files?.[0]);
            // So the same file can be picked again after removing it.
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={!currentUserId}
          aria-label="Add a photo"
          className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface text-muted transition-colors hover:text-foreground disabled:opacity-40"
        >
          <ImageIcon size={17} />
        </button>

        <button
          type="button"
          onClick={() => setGifOpen((v) => !v)}
          aria-pressed={gifOpen}
          className={`flex h-9 items-center justify-center rounded-lg px-2 text-[11px] font-black tracking-wide transition-colors ${
            gifOpen
              ? "bg-accent text-accent-ink"
              : "bg-surface text-muted hover:text-foreground"
          }`}
        >
          GIF
        </button>

        <div className="relative flex-1">
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setCursor(e.target.selectionStart ?? 0);
            }}
            onSelect={(e) =>
              setCursor((e.target as HTMLInputElement).selectionStart ?? 0)
            }
            onBlur={() => setTimeout(resetPicker, 150)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) void send();
            }}
            placeholder={
              replyTo
                ? `Reply to @${replyTo.username}...`
                : photo
                ? "Say something about it..."
                : "Add a comment..."
            }
            className="h-10 w-full rounded-pill bg-surface px-4 text-sm outline-none placeholder:text-faint focus:border-white/25"
          />
          <SuggestionDropdown
            suggestions={suggestions}
            onSelect={(s) => {
              const { newValue, newCursor } = applySuggestion(text, cursor, s);
              setText(newValue);
              setCursor(newCursor);
              setTimeout(
                () => inputRef.current?.setSelectionRange(newCursor, newCursor),
                0
              );
              resetPicker();
            }}
          />
        </div>

        <button
          type="button"
          onClick={() => void send()}
          disabled={(!text.trim() && !photo) || posting}
          className="flex h-10 w-10 items-center justify-center rounded-[13px] bg-accent text-accent-ink transition active:scale-90 disabled:opacity-40"
        >
          {posting ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <SendIcon size={16} weight="fill" />
          )}
        </button>
      </div>
    </div>
  );
}

/* --- Thread --------------------------------------------------------------- */
/**
 * Reporting is not here: it is one of the long-press menu's items, and the
 * sheet calls it directly. A row only needs what a row offers.
 */
type RowHandlers = {
  onHype: (n: Node) => void;
  onReply: (threadId: string, username: string) => void;
  onLongPress: (n: Node, threadId: string, box: Box) => void;
  onZoom: (src: string) => void;
  /** The comment being rewritten right now, if it is this one. */
  editing: { id: string; text: string } | null;
  onEditChange: (text: string) => void;
  onEditSave: () => void;
  onEditCancel: () => void;
  savingEdit: boolean;
};

const Thread = memo(function Thread({
  root,
  replies,
  open,
  onToggleReplies,
  focusId,
  freshId,
  ...handlers
}: {
  root: Node;
  replies: Node[];
  open: boolean;
  onToggleReplies: (id: string) => void;
  focusId?: string | null;
  /** The comment just left by this reader, still melting back in. */
  freshId?: string | null;
} & RowHandlers) {
  return (
    <div>
      <Row
        node={root}
        threadId={root.id}
        focused={focusId === root.id}
        fresh={freshId === root.id}
        {...handlers}
      />

      {replies.length > 0 && (
        <button
          type="button"
          onClick={() => onToggleReplies(root.id)}
          className="mt-2 ml-[52px] flex items-center gap-1.5 text-xs font-semibold text-accent"
        >
          <ChevronDown
            size={14}
            className={`transition-transform ${open ? "rotate-180" : ""}`}
          />
          {open
            ? "Hide replies"
            : `${replies.length} ${replies.length === 1 ? "reply" : "replies"}`}
        </button>
      )}

      {open && replies.length > 0 && (
        <div className="mt-2 ml-[17px] flex flex-col gap-4 border-l-2 border-border/60 pl-5">
          {replies.map((r) => (
            <Row
              key={r.id}
              node={r}
              threadId={root.id}
              compact
              focused={focusId === r.id}
              fresh={freshId === r.id}
              {...handlers}
            />
          ))}
        </div>
      )}
    </div>
  );
});

/** The row's place on the screen, or nothing much if it has gone. */
function boxOf(el: HTMLElement | null): Box {
  const r = el?.getBoundingClientRect();
  return r ? { left: r.left, top: r.top, width: r.width, height: r.height } : { left: 0, top: 0, width: 0, height: 0 };
}

/* --- One comment ---------------------------------------------------------- */
/** Hold to act. Long enough not to fire while scrolling the thread. */
const HOLD_MS = 400;

const Row = memo(function Row({
  node,
  threadId,
  compact = false,
  focused = false,
  fresh = false,
  onHype,
  onReply,
  onLongPress,
  onZoom,
  editing,
  onEditChange,
  onEditSave,
  onEditCancel,
  savingEdit,
}: {
  node: Node;
  threadId: string;
  compact?: boolean;
  /** This is the comment the URL asked for. */
  focused?: boolean;
  /** You just left this one: it arrives lime and melts back in. */
  fresh?: boolean;
} & RowHandlers) {
  const name = node.profiles?.display_name ?? node.profiles?.username ?? "User";
  const username = node.profiles?.username;
  const hue = node.profiles?.avatar_hue ?? 280;
  const size = compact ? 28 : 34;

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const point = useRef({ x: 0, y: 0 });
  const rowRef = useRef<HTMLDivElement>(null);

  // Arriving from a notification, put the comment on screen. Without this the
  // deep link would open the right sheet and leave you to find the row.
  useEffect(() => {
    if (!focused) return;
    const id = setTimeout(
      () => rowRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }),
      120
    );
    return () => clearTimeout(id);
  }, [focused]);

  const cancel = () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  };
  useEffect(() => cancel, []);

  return (
    <div
      ref={rowRef}
      className={`flex gap-3 ${
        focused
          ? "-mx-2 rounded-xl bg-accent/[0.09] px-2 py-2 ring-1 ring-accent/30"
          : fresh
            // Yours, washed in lime and draining back to nothing. No ring and
            // no inset: the row must not change shape on its way back to
            // being an ordinary comment, or the whole thread shifts when the
            // wash ends.
            ? "animate-comment-melt rounded-xl"
            : ""
      }`}
    >
      {/* Their face takes you to them. It used to open the photo full
          screen, which is a picture of a person where you expected the
          person — the same fix the feed card's header already had. */}
      <Link
        href={node.profiles?.username ? `/u/${node.profiles.username}` : "#"}
        aria-label={`${name}'s profile`}
        className="shrink-0 transition-transform active:scale-95"
      >
        <AvatarFrame wearer={node.profiles} size={size}>
          <Avatar
            name={name}
            hue={hue}
            size={size}
            src={node.profiles?.avatar_url ?? undefined}
          />
        </AvatarFrame>
      </Link>

      <div className="min-w-0 flex-1">
        <div
          className="select-none"
          onPointerDown={(e) => {
            point.current = { x: e.clientX, y: e.clientY };
            cancel();
            timer.current = setTimeout(() => {
              timer.current = null;
              onLongPress(node, threadId, boxOf(rowRef.current));
            }, HOLD_MS);
          }}
          onPointerUp={cancel}
          onPointerLeave={cancel}
          onPointerCancel={cancel}
          onPointerMove={(e) => {
            // Only a real drag disarms it. Cancelling on ANY move meant the
            // tremor in a resting thumb could stop the hold from ever firing.
            if (
              Math.abs(e.clientX - point.current.x) > 8 ||
              Math.abs(e.clientY - point.current.y) > 8
            )
              cancel();
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            onLongPress(node, threadId, boxOf(rowRef.current));
          }}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            {/* Plainly, whatever the author wears elsewhere. A thread is a
                column of names a line apart, and six display faces and a set
                of glows down the side of it turns reading who said what into
                work. The badge still shows; the font does not. */}
            <span className="truncate text-sm font-semibold">{name}</span>
            {node.profiles?.is_verified && <VerifiedBadge className="h-3 w-3 shrink-0" />}
            <span className="text-xs text-faint">
              · {timeAgoShort(node.created_at)}
              {wasEdited(node.created_at, node.updated_at) && " · edited"}
            </span>
            {node.pinned_at && (
              <span
                className="flex shrink-0 items-center gap-0.5 rounded-pill bg-accent/15 px-1.5 py-px text-[10px] font-bold text-accent"
                data-pinned-comment
              >
                <Pin size={9} fill="currentColor" strokeWidth={0} aria-hidden />
                Pinned
              </span>
            )}
          </div>

          {/* A photo, if there is one, then whatever was said about it.
              GIFs still arrive in the body — see mediaBody — so both are
              drawn the same way and both open full-screen. */}
          {(node.image_url || mediaBody(node.body)) && (
            <button
              type="button"
              onClick={() => onZoom(node.image_url ?? mediaBody(node.body)!)}
              className="mt-1.5 block max-w-[240px] overflow-hidden rounded-xl bg-surface ring-1 ring-border transition active:scale-[0.99]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={node.image_url ?? mediaBody(node.body)!}
                alt={node.image_url ? "Photo in a comment" : "GIF"}
                loading="lazy"
                decoding="async"
                className="max-h-[260px] w-auto object-cover"
              />
            </button>
          )}

          {editing?.id === node.id ? (
            <form
              data-editing-comment
              className="mt-1 flex items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                onEditSave();
              }}
              // The hold-to-act listener is on the wrapper; typing is not a hold.
              onPointerDown={(e) => e.stopPropagation()}
            >
              <input
                autoFocus
                value={editing.text}
                onChange={(e) => onEditChange(e.target.value.slice(0, 1000))}
                onKeyDown={(e) => {
                  if (e.key === "Escape") onEditCancel();
                }}
                aria-label="Edit your comment"
                className="h-9 min-w-0 flex-1 rounded-xl bg-surface px-3 text-sm outline-none"
              />
              <button
                type="submit"
                disabled={savingEdit || !editing.text.trim()}
                aria-label="Save"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-ink disabled:opacity-60"
              >
                {savingEdit ? <Loader2 size={15} className="animate-spin" /> : <Check size={16} strokeWidth={2.6} />}
              </button>
              <button
                type="button"
                onClick={onEditCancel}
                aria-label="Cancel"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface text-muted"
              >
                <X size={16} />
              </button>
            </form>
          ) : !mediaBody(node.body) && node.body.trim() !== "" ? (
            <ExpandableText
              className="mt-0.5 text-sm leading-snug text-foreground/90"
              clampClass="line-clamp-4"
            >
              {/* Mentions and hashtags read as links here, as they do on a
                  post. The composer has offered a mention picker all along;
                  what it inserted then rendered as plain text. */}
              <p className="break-words">
                <RichPostText text={node.body} />
              </p>
            </ExpandableText>
          ) : null}
        </div>

        <div className="mt-1.5 flex items-center gap-4">
          {/* The star is 13px because it is a footnote on a comment, but 13px
              was also all you could hit: the audit missed it with a thumb
              twice. The padding grows the target to 36px without moving the
              glyph, and the negative margin keeps the row's own height. */}
          <button
            type="button"
            onClick={() => onHype(node)}
            data-comment-hype
            className={`-my-2.5 -ml-1.5 flex items-center gap-1 px-1.5 py-2.5 text-xs font-medium ${
              node.hyped ? "text-hype" : "text-faint hover:text-muted"
            }`}
          >
            <HypeIcon size={13} fill={node.hyped ? "currentColor" : "none"} />
            {node.hypeCount > 0 && formatCount(node.hypeCount)}
          </button>

          {username && (
            <button
              type="button"
              onClick={() => onReply(threadId, username)}
              className="-my-2.5 px-1.5 py-2.5 text-xs font-medium text-faint hover:text-muted"
            >
              Reply
            </button>
          )}

          {node.reported && (
            <span className="flex items-center gap-1 text-xs font-medium text-accent">
              <Flag size={11} /> Reported
            </span>
          )}

          {/* Everything else — reply, forward, copy, pin, edit, report,
              delete — is behind this and behind a hold, which open the same
              thing. Holding is the quicker way once you know it; nothing in
              a thread told you it was there, so there is a button too.
              Report used to be a permanent button on every comment by
              someone else: the one thing you rarely want, at the same weight
              as Reply, on every row. */}
          <button
            type="button"
            aria-label="Comment options"
            onClick={() => onLongPress(node, threadId, boxOf(rowRef.current))}
            className="-my-1 ml-auto flex h-6 w-6 items-center justify-center rounded-full text-faint transition-colors hover:text-muted active:bg-surface"
          >
            <MoreHorizontal size={15} />
          </button>
        </div>
      </div>
    </div>
  );
});
