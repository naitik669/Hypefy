import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type GestureResponderHandlers,
  type ViewInstance,
  type TextInputInstance,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import * as Clipboard from "expo-clipboard";
import { uuid } from "expo";
import {
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  Copy,
  CornerUpLeft,
  Flag,
  Image as ImageIcon,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react-native";
import type { Session } from "@supabase/supabase-js";
import { withReplyName, withoutReplyName } from "@hypefy/core/reply-text";
import { commentProblem, mediaBody, MAX_COMMENT } from "@hypefy/core/comments";
import { wasEdited } from "@hypefy/core/post-controls";
import { HELD_INSET, heldPlacement, type HeldBox } from "@hypefy/core/held-comment";
import { formatCount } from "@hypefy/core/format";
import { timeAgoShort } from "@hypefy/core/time";
import { tolerate } from "@hypefy/core/query";
import { supabase } from "@/supabase";
import {
  commentsOff as readCommentsOff,
  countComments,
  createComment,
  deleteComment,
  editComment,
  fetchComment,
  flipHype,
  hypeComment,
  loadComments,
  ownerOf,
  pinComment,
  thread,
  withPin,
  without,
  type Comment,
} from "@/comments/load";
import { beginRead, moveComments, noteRead } from "@/feed/marks";
import { heldActions, undoable, uploadCommentPhoto, type HeldKey } from "@/comments/actions";
import { renderWithManipulator } from "@/create/render";
import type { Picked } from "@/create/photo-prep";
import { GifPane } from "@/stickers/GifPane";
import { searchGifs, type GifFetch, type PhoneGif } from "@/stickers/gifs";
import { NoticeStrip } from "@/settings/controls";
import { useNotice } from "@/settings/notice";
import { siteOrigin } from "@/site";
import { Avatar } from "@/avatar";
import { AvatarFrame } from "@/cosmetics/AvatarFrame";
import { VerifiedStar, HypeIcon } from "@/glyphs";
import { Appear } from "@/motion/Appear";
import { Melt } from "@/motion/Melt";
import { base, palette, type, family } from "@/theme";
import { SafetyMenu } from "@/safety/SafetyMenu";

/**
 * A post's or a Shot's comments — the web's CommentsSheet, top to bottom:
 * "Comments · N", threads with their replies folded under "N replies", a
 * hype star and Reply on every comment, ⋯ and a hold for the rest (Reply,
 * Copy, Pin, Edit, Report, Delete with Undo), "Load more comments", and the
 * composer with a photo button, GIF, a reply banner and the lime send key.
 *
 * Where this differs from the web, and why:
 *  - **A screen, not a sheet, for a post.** On the web this is a BottomSheet
 *    over the feed; over a Shot it is one here too (shots/CommentsSheet),
 *    because the Shot goes on playing above it. For a post it is a route, so the system back gesture and the hardware
 *    button close it; the surface is the sheet's own (elevated), and the
 *    title is the sheet's title.
 *  - **No Forward** in the held menu: it opens the share-to-DM sheet, which
 *    the phone does not have yet.
 *  - **No @/# suggestions** under the composer, and a tapped photo does not
 *    open full screen: neither the dropdown nor the zoom viewer is ported.
 *  - **Notices** ("Comment deleted · Undo", failures) are a strip at the
 *    foot, not a toast: the phone has no app-wide toast.
 */

type Held = { node: Comment; threadId: string; box: HeldBox };

export function CommentsView({
  id,
  owner: named,
  target,
  sheet,
  onCount,
  pinned,
}: {
  id: string;
  owner?: string;
  /** A Shot's comments, or a post's: whoever opens this says which. */
  target: "shot" | "post";
  /** Drawn in a sheet over what it is about: a grip in place of Back. */
  sheet?: {
    /** Closes the sheet, which would otherwise stay over whatever opens next. */
    onLeave: () => void;
    handle: GestureResponderHandlers;
    pull: GestureResponderHandlers;
  };
  /** How many there are, as it changes. */
  onCount?: (n: number) => void;
  /**
   * Drawn at the very top of the sheet, under the grip and above the title,
   * laid out rather than floated, so everything below starts beneath it:
   * the post's card (feed/CommentStage). Only a sheet has one; opened as a
   * screen of its own, these comments arrived from somewhere other than the
   * post, so there is no post to stand above them.
   */
  pinned?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  /** Whose post it is: from the card that opened this, or read when a notification did. */
  const [found, setFound] = useState<string | null>(null);
  const owner = named ?? found;
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const [off, setOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [replyTo, setReplyTo] = useState<{ id: string; username: string } | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  /**
   * The comment you just left: it arrives washed in lime and melts back into
   * the thread over MELT_MS, as the web's animate-comment-melt (his note 4).
   */
  const [fresh, setFresh] = useState<string | null>(null);
  const [reporting, setReporting] = useState<Comment | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [undo, setUndo] = useState<{ cancel: () => void; flush: () => void; restore: Comment[] } | null>(null);
  const [notice, say] = useNotice();
  /** The keyset cursor: created_at of the newest comment loaded. */
  const cursor = useRef<string | null>(null);
  /** A delete still inside its Undo window, run when the screen closes. */
  const pendingDelete = useRef<{ flush: () => void } | null>(null);

  type Loaded =
    | { kind: "ok"; comments: Comment[]; more: boolean; viewerId: string | null; total: number | null; off: boolean; owner: string | null }
    | { kind: "failed"; message: string };

  const fetchAll = useCallback(async (): Promise<Loaded> => {
    try {
      const auth = await supabase.auth.getUser();
      const me = auth.data.user?.id ?? null;
      const read = me ? beginRead(me) : null;
      const [page, count, isOff, whose] = await Promise.all([
        loadComments(supabase as never, id, target, { viewerId: me }),
        countComments(supabase as never, id, target),
        readCommentsOff(supabase as never, id, target),
        named ? Promise.resolve(named) : ownerOf(supabase as never, id, target),
      ]);
      if (read && count !== null) noteRead(read, target, [[id, { comments: count }]]);
      return { kind: "ok", comments: page.comments, more: page.more, viewerId: me, total: count, off: isOff, owner: whose };
    } catch (e) {
      return { kind: "failed", message: e instanceof Error ? e.message : "Could not load the comments." };
    }
  }, [id, target, named]);

  /** Applies a result. Never called synchronously from an effect body. */
  const apply = useCallback((result: Loaded) => {
    if (result.kind === "failed") {
      setError(result.message);
      return;
    }
    setError(null);
    setViewerId(result.viewerId);
    setComments(result.comments);
    setMore(result.more);
    setTotal(result.total);
    setOff(result.off);
    setFound(result.owner);
    cursor.current = result.comments[result.comments.length - 1]?.created_at ?? null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await fetchAll();
      if (!cancelled) apply(result);
    })();
    return () => {
      cancelled = true;
      // Leaving inside the Undo window still deletes, as the web's pagehide flush.
      pendingDelete.current?.flush();
    };
  }, [fetchAll, apply]);

  const loadMore = useCallback(async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await loadComments(supabase as never, id, target, { after: cursor.current, viewerId });
      cursor.current = page.comments[page.comments.length - 1]?.created_at ?? cursor.current;
      setComments((prev) => [...(prev ?? []), ...page.comments]);
      if (!page.more) setMore(false);
    } catch {
      say("Couldn't load more comments.", "error");
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, id, target, viewerId, say]);

  const patch = useCallback((cid: string, fn: (n: Comment) => Comment) => {
    setComments((prev) => (prev ?? []).map((n) => (n.id === cid ? fn(n) : n)));
  }, []);

  const hype = useCallback(
    async (node: Comment) => {
      if (!viewerId) return;
      patch(node.id, flipHype);
      const res = await hypeComment(supabase as never, node.id);
      if ("error" in res) {
        patch(node.id, flipHype); // undo
        say(res.error, "error");
      }
    },
    [viewerId, patch, say],
  );

  /** The count up here and the one on the card behind (feed/marks), which outlives this screen. */
  const move = useCallback(
    (by: number) => {
      setTotal((t) => (t === null ? t : Math.max(0, t + by)));
      moveComments(target, id, by);
    },
    [target, id],
  );

  const remove = useCallback(
    (cid: string) => {
      const restore = comments ?? [];
      setComments(without(restore, cid));
      move(-1);
      const job = undoable(async () => {
        pendingDelete.current = null;
        setUndo(null);
        if (!(await deleteComment(supabase as never, cid))) {
          say("Couldn't delete that comment.", "error");
          setComments(restore);
          move(1);
        }
      });
      pendingDelete.current?.flush();
      pendingDelete.current = job;
      setUndo({ ...job, restore });
    },
    [comments, say, move],
  );

  const takeBack = useCallback(() => {
    if (!undo) return;
    undo.cancel();
    pendingDelete.current = null;
    setComments(undo.restore);
    move(1);
    setUndo(null);
  }, [undo, move]);

  const pin = useCallback(
    async (node: Comment) => {
      const next = !node.pinned_at;
      if (!(await pinComment(supabase as never, node.id, next))) {
        say("Couldn't pin that comment.", "error");
        return;
      }
      setComments((prev) => withPin(prev ?? [], node.id, next));
      say(next ? "Pinned to the top" : "Unpinned", "plain");
    },
    [say],
  );

  const saveEdit = useCallback(async () => {
    if (!editing) return;
    const text = editing.text.trim();
    if (!text) {
      say("A comment can't be empty.", "error");
      return;
    }
    setSavingEdit(true);
    const ok = await editComment(supabase as never, editing.id, text);
    setSavingEdit(false);
    if (!ok) {
      say("Couldn't save that change.", "error");
      return;
    }
    patch(editing.id, (n) => ({ ...n, body: text, updated_at: new Date().toISOString() }));
    setEditing(null);
  }, [editing, patch, say]);

  /** Posts one comment, a reply when there is a reply target; true when it went. */
  const submit = useCallback(
    async (body: string, imageUrl: string | null = null): Promise<boolean> => {
      const parentId = replyTo?.id ?? null;
      const result = await createComment(supabase as never, { postId: id, ownerId: owner, body, kind: target, parentId, imageUrl });
      if ("error" in result) {
        // Postgres names the cause: a rate limit reads very differently from a dead session.
        say(result.error, "error");
        return false;
      }
      // It was sent, whether or not it can be read back.
      move(1);
      const row = await fetchComment(supabase as never, result.id);
      if (row) {
        setComments((prev) => [...(prev ?? []), row]);
        setFresh(row.id);
        if (parentId) setExpanded((prev) => new Set(prev).add(parentId));
      }
      setReplyTo(null);
      return true;
    },
    [owner, replyTo, id, target, say, move],
  );

  const toggleReplies = useCallback((rid: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(rid)) next.delete(rid);
      else next.add(rid);
      return next;
    });
  }, []);

  const threads = useMemo(() => (comments ? thread(comments) : []), [comments]);

  const runHeld = useCallback(
    (key: HeldKey) => {
      if (!held) return;
      const { node, threadId } = held;
      setHeld(null);
      if (key === "reply" && node.profiles?.username) setReplyTo({ id: threadId, username: node.profiles.username });
      else if (key === "copy") void Clipboard.setStringAsync(node.body);
      else if (key === "pin" || key === "unpin") void pin(node);
      else if (key === "edit") setEditing({ id: node.id, text: node.body });
      else if (key === "report") setReporting(node);
      else if (key === "delete") remove(node.id);
    },
    [held, pin, remove],
  );

  const askGifs = useCallback(async (query: string) => {
    const { session } = tolerate<{ session: Session | null }>(await supabase.auth.getSession(), "session");
    return searchGifs({ fetch: fetch as unknown as GifFetch, origin: siteOrigin(), token: session?.access_token ?? null, query });
  }, []);

  const shown = total ?? comments?.length ?? 0;
  useEffect(() => {
    if (total !== null) onCount?.(total);
  }, [total, onCount]);

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      {sheet ? (
        <View {...sheet.pull}>
          <View {...sheet.handle} style={styles.sheetHead}>
            <View style={styles.grip} />
            {/* The post's card comes first, under the grip, and the count
                sits beneath it: Naitik's 31 Dec edit of the drawing. */}
            {pinned}
            <Text accessibilityRole="header" style={[styles.title, styles.sheetTitle]}>{`Comments · ${shown}`}</Text>
          </View>
        </View>
      ) : (
        <View style={[styles.head, { paddingTop: insets.top + 12 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={10}
            onPress={() => router.back()}
            style={styles.back}
          >
            <ChevronLeft size={24} color={palette.foreground} />
          </Pressable>
          <Text accessibilityRole="header" style={styles.title}>{`Comments · ${shown}`}</Text>
        </View>
      )}

      {error ? (
        <View style={base.centre}>
          <Text style={base.title}>Could not load the comments</Text>
          <Text style={[base.body, styles.gap]}>{error}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try again"
            style={styles.retry}
            onPress={() => void fetchAll().then(apply)}
          >
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : comments === null ? (
        <View style={styles.loading}>
          <ActivityIndicator color={palette.muted} />
        </View>
      ) : (
        <FlatList
          data={threads}
          keyExtractor={(t) => t.root.id}
          renderItem={({ item }) => (
            <Thread
              root={item.root}
              replies={item.replies}
              open={expanded.has(item.root.id)}
              onToggle={toggleReplies}
              onHype={(n) => void hype(n)}
              onReply={(threadId, username) => setReplyTo({ id: threadId, username })}
              onHold={(node, threadId, box) => setHeld({ node, threadId, box })}
              freshId={fresh}
              onLeave={sheet?.onLeave}
              editing={editing}
              onEditChange={(text) => setEditing((e) => (e ? { ...e, text: text.slice(0, 1000) } : e))}
              onEditSave={() => void saveEdit()}
              onEditCancel={() => setEditing(null)}
              savingEdit={savingEdit}
            />
          )}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={styles.empty}>Quiet so far. Drop the first take.</Text>}
          ListFooterComponent={
            more ? (
              <Pressable
                accessibilityRole="button"
                disabled={loadingMore}
                onPress={() => void loadMore()}
                style={[styles.more, loadingMore && styles.moreBusy]}
              >
                {loadingMore ? <ActivityIndicator size="small" color={palette.muted} /> : null}
                <Text style={styles.moreText}>Load more comments</Text>
              </Pressable>
            ) : undefined
          }
          initialNumToRender={12}
        />
      )}

      <View style={[styles.footer, { paddingBottom: insets.bottom + 10 }]}>
        {off && viewerId !== owner ? (
          <Text style={styles.offText}>Comments are off for this one.</Text>
        ) : (
          <Composer
            replyTo={replyTo}
            viewerId={viewerId}
            onCancelReply={() => setReplyTo(null)}
            onSubmit={submit}
            askGifs={askGifs}
            onProblem={(m) => say(m, "error")}
          />
        )}
      </View>

      {held ? (
        <HeldMenu
          node={held.node}
          box={held.box}
          actions={heldActions(held.node, viewerId, owner)}
          onPick={runHeld}
          onClose={() => setHeld(null)}
        />
      ) : null}

      {reporting ? (
        <SafetyMenu
          open
          onClose={() => {
            setReporting(null);
          }}
          target={{ type: "comment", id: reporting.id, authorId: reporting.user_id, username: reporting.profiles?.username }}
          viewerId={viewerId}
        />
      ) : null}

      {undo ? (
        <View style={[styles.undoBar, { bottom: insets.bottom + 84 }]}>
          <Text style={styles.undoText}>Comment deleted</Text>
          <Pressable accessibilityRole="button" onPress={takeBack} hitSlop={8}>
            <Text style={styles.undoAction}>Undo</Text>
          </Pressable>
        </View>
      ) : (
        <NoticeStrip text={notice} bottom={insets.bottom + 84} />
      )}
    </KeyboardAvoidingView>
  );
}

/* --- Thread ---------------------------------------------------------------- */

type RowHandlers = {
  onHype: (n: Comment) => void;
  onReply: (threadId: string, username: string) => void;
  onHold: (n: Comment, threadId: string, box: HeldBox) => void;
  editing: { id: string; text: string } | null;
  onEditChange: (text: string) => void;
  onEditSave: () => void;
  onEditCancel: () => void;
  savingEdit: boolean;
  onLeave?: () => void;
  /** The comment just left by this reader, still melting back in. */
  freshId?: string | null;
};

/** A root, the "N replies" toggle under it, and the replies on a rule when open. */
function Thread({
  root,
  replies,
  open,
  onToggle,
  ...handlers
}: { root: Comment; replies: Comment[]; open: boolean; onToggle: (id: string) => void } & RowHandlers) {
  return (
    <View style={styles.thread}>
      <Row node={root} threadId={root.id} {...handlers} />
      {replies.length > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => onToggle(root.id)} style={styles.toggle}>
          <View style={open ? styles.flipped : undefined}>
            <ChevronDown size={14} color={palette.accent} />
          </View>
          <Text style={styles.toggleText}>
            {open ? "Hide replies" : `${replies.length} ${replies.length === 1 ? "reply" : "replies"}`}
          </Text>
        </Pressable>
      ) : null}
      {open && replies.length > 0 ? (
        <View style={styles.replies}>
          {replies.map((r) => (
            <Row key={r.id} node={r} threadId={root.id} compact {...handlers} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Hold to act, as the web's HOLD_MS. */
const HOLD_MS = 400;

function Row({
  node,
  threadId,
  compact = false,
  onHype,
  onReply,
  onHold,
  editing,
  onEditChange,
  onEditSave,
  onEditCancel,
  savingEdit,
  onLeave,
  freshId,
}: { node: Comment; threadId: string; compact?: boolean } & RowHandlers) {
  const profile = node.profiles;
  const name = profile?.display_name ?? profile?.username ?? "User";
  const username = profile?.username ?? null;
  const size = compact ? 28 : 34;
  const media = node.image_url ?? mediaBody(node.body);
  const words = !mediaBody(node.body) && node.body.trim() !== "";
  const count = node.hype_count ?? 0;
  /** The row itself, measured when it is held so the card lifts over it. */
  const self = useRef<ViewInstance>(null);
  const lift = () =>
    self.current?.measureInWindow((left: number, top: number, width: number, height: number) =>
      onHold(node, threadId, { left, top, width, height }),
    );

  return (
    <Melt play={freshId === node.id}>
    <View ref={self} style={styles.row}>
      {/* Their face takes you to them, as on the web. */}
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${name}'s profile`}
        disabled={!username}
        onPress={() => {
          if (!username) return;
          onLeave?.();
          router.push({ pathname: "/u/[username]", params: { username } });
        }}
      >
        <AvatarFrame wearer={profile} size={size}>
          <Avatar name={name} hue={profile?.avatar_hue ?? 280} size={size} src={profile?.avatar_url} />
        </AvatarFrame>
      </Pressable>

      <View style={styles.rowBody}>
        <Pressable
          accessibilityHint="Hold for options"
          onLongPress={lift}
          delayLongPress={HOLD_MS}
        >
          <View style={styles.rowHead}>
            <Text style={styles.rowName} numberOfLines={1}>
              {name}
            </Text>
            {profile?.is_verified ? <VerifiedStar size={12} /> : null}
            <Text style={styles.rowWhen} numberOfLines={1}>
              · {timeAgoShort(node.created_at)}
              {wasEdited(node.created_at, node.updated_at) ? " · edited" : ""}
            </Text>
            {node.pinned_at ? (
              <View style={styles.pinned}>
                <Pin size={9} color={palette.accent} fill={palette.accent} strokeWidth={0} />
                <Text style={styles.pinnedText}>Pinned</Text>
              </View>
            ) : null}
          </View>

          {media ? (
            <View style={styles.media}>
              <Image
                source={{ uri: media }}
                accessibilityLabel={node.image_url ? "Photo in a comment" : "GIF"}
                style={styles.mediaImage}
                contentFit="cover"
              />
            </View>
          ) : null}

          {editing?.id === node.id ? (
            <View style={styles.editRow}>
              <TextInput
                autoFocus
                value={editing.text}
                onChangeText={onEditChange}
                accessibilityLabel="Edit your comment"
                style={styles.editInput}
                placeholderTextColor={palette.faint}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Save"
                disabled={savingEdit || !editing.text.trim()}
                onPress={onEditSave}
                style={[styles.editSave, (savingEdit || !editing.text.trim()) && styles.dim]}
              >
                {savingEdit ? <ActivityIndicator size="small" color={palette.accentInk} /> : <Check size={16} strokeWidth={2.6} color={palette.accentInk} />}
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={onEditCancel} style={styles.editCancel}>
                <X size={16} color={palette.muted} />
              </Pressable>
            </View>
          ) : words ? (
            <Text style={styles.rowText} numberOfLines={4}>
              {node.body}
            </Text>
          ) : null}
        </Pressable>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={node.hyped ? "Remove hype" : "Hype"}
            accessibilityState={{ selected: !!node.hyped }}
            hitSlop={8}
            onPress={() => onHype(node)}
            style={styles.action}
          >
            <HypeIcon
              size={13}
              color={node.hyped ? palette.hype : palette.faint}
              fill={node.hyped ? palette.hype : "none"}
            />
            {count > 0 ? (
              <Text style={[styles.actionText, { color: node.hyped ? palette.hype : palette.faint }]}>{formatCount(count)}</Text>
            ) : null}
          </Pressable>
          {username ? (
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => onReply(threadId, username)}>
              <Text style={styles.actionText}>Reply</Text>
            </Pressable>
          ) : null}
          {node.reported ? (
            <View style={styles.action}>
              <Flag size={11} color={palette.accent} />
              <Text style={[styles.actionText, { color: palette.accent }]}>Reported</Text>
            </View>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Comment options"
            hitSlop={8}
            onPress={lift}
            style={styles.options}
          >
            <MoreHorizontal size={15} color={palette.faint} />
          </Pressable>
        </View>
      </View>
    </View>
    </Melt>
  );
}

/* --- Held menu ------------------------------------------------------------- */

const HELD: Record<HeldKey, { label: string; icon: LucideIcon; danger?: boolean }> = {
  reply: { label: "Reply", icon: CornerUpLeft },
  copy: { label: "Copy", icon: Copy },
  pin: { label: "Pin", icon: Pin },
  unpin: { label: "Unpin", icon: PinOff },
  edit: { label: "Edit", icon: Pencil },
  report: { label: "Report", icon: Flag },
  delete: { label: "Delete", icon: Trash2, danger: true },
};

/**
 * The web's HeldCommentMenu: the comment lifted exactly where it stands,
 * with its options against it (heldPlacement) and Delete in a card of its
 * own. It used to fly to the middle of the screen, which moved the thing
 * being held away from the thumb holding it.
 */
function HeldMenu({
  node,
  box,
  actions,
  onPick,
  onClose,
}: {
  node: Comment;
  /** Where the comment is on the screen, measured when it was held. */
  box: HeldBox;
  actions: HeldKey[];
  onPick: (key: HeldKey) => void;
  onClose: () => void;
}) {
  const screen = useWindowDimensions();
  const name = node.profiles?.display_name || node.profiles?.username || "Someone";
  const body = node.body.trim();
  const place = heldPlacement(box, actions.length, { width: screen.width, height: screen.height });
  const plain = actions.filter((key) => !HELD[key].danger);
  const danger = actions.filter((key) => HELD[key].danger);
  const option = (key: HeldKey, delay: number) => {
    const a = HELD[key];
    const Icon = a.icon;
    const colour = a.danger ? palette.danger : "rgba(255, 255, 255, 0.9)";
    return (
      // The web's 40 + 22 per row: the comment is read first, its actions second.
      <Appear key={key} as="tile" delay={delay}>
        <Pressable
          accessibilityRole="button"
          onPress={() => onPick(key)}
          style={({ pressed }) => [styles.heldTile, pressed && styles.heldPressed]}
        >
          <Icon size={20} strokeWidth={2.1} color={colour} />
          <Text style={[styles.heldLabel, { color: colour }]}>{a.label}</Text>
        </Pressable>
      </Appear>
    );
  };
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.heldWrap}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.heldScrim} />
        <Appear
          as="held"
          style={[styles.heldCard, { left: place.card.left, top: place.card.top, width: place.card.width }]}
        >
          <View style={styles.heldRow}>
            <Avatar name={name} hue={node.profiles?.avatar_hue ?? 200} src={node.profiles?.avatar_url} size={34} />
            <View style={styles.heldWords}>
              <Text style={styles.heldName} numberOfLines={1}>
                {name}
              </Text>
              {node.image_url ? <Image source={{ uri: node.image_url }} style={styles.heldImage} contentFit="cover" /> : null}
              {body !== "" ? (
                <Text style={styles.heldBody} numberOfLines={12}>
                  {body}
                </Text>
              ) : !node.image_url ? (
                <View style={styles.heldPicture}>
                  <ImageIcon size={15} color={palette.faint} />
                  <Text style={styles.heldPictureText}>A picture</Text>
                </View>
              ) : null}
            </View>
          </View>
        </Appear>
        <View style={[styles.heldMenu, { left: place.menu.left, top: place.menu.top, width: place.menu.width }]}>
          <View style={styles.heldSheet}>{plain.map((key, i) => option(key, 40 + i * 22))}</View>
          {danger.length > 0 && (
            <View style={[styles.heldSheet, styles.heldDanger]}>
              {danger.map((key, i) => option(key, 40 + (plain.length + i) * 22))}
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

/* --- Composer -------------------------------------------------------------- */

function Composer({
  replyTo,
  viewerId,
  onCancelReply,
  onSubmit,
  askGifs,
  onProblem,
}: {
  replyTo: { id: string; username: string } | null;
  viewerId: string | null;
  onCancelReply: () => void;
  onSubmit: (body: string, imageUrl?: string | null) => Promise<boolean>;
  askGifs: (query: string) => ReturnType<typeof searchGifs>;
  onProblem: (message: string) => void;
}) {
  const input = useRef<TextInputInstance>(null);
  const [text, setText] = useState("");
  const [posting, setPosting] = useState(false);
  const [gifOpen, setGifOpen] = useState(false);
  const [photo, setPhoto] = useState<Picked | null>(null);
  const [lastReply, setLastReply] = useState<string | null>(null);

  /** Whose name was last put in the box, taken out when the reply moves. */
  const [named, setNamed] = useState<string | null>(null);

  // A reply starts with the name it answers, before any words already typed, as on the web.
  if ((replyTo?.id ?? null) !== lastReply) {
    setLastReply(replyTo?.id ?? null);
    if (replyTo) {
      setText((t) => withReplyName(t, replyTo.username, named));
      setNamed(replyTo.username);
    }
  }

  useEffect(() => {
    if (!replyTo) return;
    const t = setTimeout(() => input.current?.focus(), 60);
    return () => clearTimeout(t);
  }, [replyTo]);

  async function pick() {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
    const a = picked.canceled ? null : picked.assets[0];
    if (a) {
      setPhoto({ uri: a.uri, width: a.width, height: a.height });
      setGifOpen(false);
      input.current?.focus();
    }
  }

  async function send() {
    const body = text.trim();
    if ((!body && !photo) || posting || !viewerId) return;
    const problem = body ? commentProblem(body) : null;
    if (problem) {
      onProblem(problem);
      return;
    }
    setPosting(true);
    let imageUrl: string | null = null;
    if (photo) {
      imageUrl = await uploadCommentPhoto({
        bucket: supabase.storage.from("comment-images") as never,
        render: renderWithManipulator,
        newId: () => uuid.v4(),
        userId: viewerId,
        photo,
      });
      if (!imageUrl) {
        setPosting(false);
        onProblem("Couldn't upload that picture");
        return;
      }
    }
    const ok = await onSubmit(body, imageUrl);
    setPosting(false);
    // Cleared only on success: clearing always threw away what you wrote.
    if (ok) {
      setText("");
      setPhoto(null);
    }
  }

  async function sendGif(gif: PhoneGif) {
    if (posting) return;
    setPosting(true);
    const ok = await onSubmit(gif.gifUrl);
    setPosting(false);
    setGifOpen(!ok);
  }

  const canSend = (!!text.trim() || !!photo) && !posting;

  return (
    <View>
      {gifOpen ? (
        <View style={styles.gifs}>
          <GifPane ask={askGifs} onPick={(g) => void sendGif(g)} />
        </View>
      ) : null}

      {replyTo ? (
        <View style={styles.replying}>
          <CornerUpLeft size={13} color={palette.faint} />
          <Text style={styles.replyingText}>
            Replying to <Text style={styles.replyingName}>@{replyTo.username}</Text>
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel reply"
            hitSlop={8}
            onPress={() => {
              onCancelReply();
              setText((t) => withoutReplyName(t, replyTo.username));
            }}
            style={styles.replyingClose}
          >
            <Text style={styles.replyingX}>×</Text>
          </Pressable>
        </View>
      ) : null}

      {photo ? (
        <View style={styles.picked}>
          <View>
            <Image source={{ uri: photo.uri }} accessibilityLabel="Selected photo" style={styles.pickedImage} contentFit="cover" />
            <Pressable accessibilityRole="button" accessibilityLabel="Remove photo" onPress={() => setPhoto(null)} style={styles.pickedRemove}>
              <X size={12} color={palette.foreground} />
            </Pressable>
          </View>
          <Text style={styles.pickedText}>Add something to say, or send it on its own.</Text>
        </View>
      ) : null}

      <View style={styles.composerRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add a photo"
          disabled={!viewerId}
          onPress={() => void pick()}
          style={[styles.tool, !viewerId && styles.faded]}
        >
          <ImageIcon size={17} color={palette.muted} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: gifOpen }}
          onPress={() => setGifOpen((v) => !v)}
          style={[styles.tool, styles.gifTool, gifOpen && styles.toolOn]}
        >
          <Text style={[styles.gifText, { color: gifOpen ? palette.accentInk : palette.muted }]}>GIF</Text>
        </Pressable>
        <TextInput
          ref={input}
          accessibilityLabel="Write a comment"
          value={text}
          onChangeText={setText}
          placeholder={replyTo ? `Reply to @${replyTo.username}...` : photo ? "Say something about it..." : "Add a comment..."}
          placeholderTextColor={palette.faint}
          maxLength={MAX_COMMENT}
          returnKeyType="send"
          onSubmitEditing={() => void send()}
          style={styles.input}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Post comment"
          accessibilityState={{ disabled: !canSend, busy: posting }}
          disabled={!canSend}
          onPress={() => void send()}
          style={({ pressed }) => [styles.send, !canSend && styles.faded, pressed && styles.pressed]}
        >
          {posting ? <ActivityIndicator size="small" color={palette.accentInk} /> : <ArrowUp size={16} strokeWidth={2.6} color={palette.accentInk} />}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // The web's sheet surface: bg-elevated.
  screen: { flex: 1, backgroundColor: palette.elevated },

  head: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12, paddingBottom: 8 },
  // The web's BottomSheet: its grip, then the title.
  // The padding is on the title, not here: what is pinned above it (the
  // post's card) carries its own, as it does on the web.
  sheetHead: { paddingTop: 12, paddingBottom: 8 },
  sheetTitle: { paddingHorizontal: 20, marginTop: 4 },
  grip: { alignSelf: "center", marginBottom: 8, height: 6, width: 40, borderRadius: 3, backgroundColor: palette.border },
  back: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  title: { color: palette.foreground, fontFamily: family.bold, fontSize: type.base },

  loading: { alignItems: "center", paddingVertical: 40 },
  list: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 12, gap: 20 },
  empty: { paddingVertical: 32, textAlign: "center", color: palette.faint, fontFamily: family.normal, fontSize: type.sm },
  gap: { marginTop: 10 },

  more: {
    alignSelf: "center",
    marginTop: 20,
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 16,
  },
  moreBusy: { opacity: 0.6 },
  moreText: { color: palette.muted, fontFamily: family.bold, fontSize: type.xs },

  thread: {},
  toggle: { marginTop: 8, marginLeft: 52, flexDirection: "row", alignItems: "center", gap: 6 },
  flipped: { transform: [{ rotate: "180deg" }] },
  toggleText: { color: palette.accent, fontFamily: family.semibold, fontSize: type.xs },
  // ml-[17px] border-l-2 border-border/60 pl-5, gap-4.
  replies: { marginTop: 8, marginLeft: 17, borderLeftWidth: 2, borderLeftColor: "rgba(42, 42, 42, 0.6)", paddingLeft: 20, gap: 16 },

  row: { flexDirection: "row", gap: 12 },
  rowBody: { flex: 1, minWidth: 0 },
  rowHead: { flexDirection: "row", alignItems: "center", gap: 4 },
  rowName: { flexShrink: 1, color: palette.foreground, fontFamily: family.semibold, fontSize: 13 },
  rowWhen: { flexShrink: 0, color: palette.faint, fontFamily: family.normal, fontSize: type.xs },
  pinned: { flexDirection: "row", alignItems: "center", gap: 2, borderRadius: 999, backgroundColor: "rgba(163, 230, 53, 0.15)", paddingHorizontal: 6, paddingVertical: 1 },
  pinnedText: { color: palette.accent, fontFamily: family.bold, fontSize: 10 },
  media: { marginTop: 6, maxWidth: 240, borderRadius: 12, overflow: "hidden", backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
  mediaImage: { width: 240, height: 180 },
  rowText: { marginTop: 2, color: "rgba(255, 255, 255, 0.9)", fontFamily: family.normal, fontSize: type.sm, lineHeight: 19 },
  editRow: { marginTop: 4, flexDirection: "row", alignItems: "center", gap: 6 },
  editInput: { flex: 1, minWidth: 0, height: 36, borderRadius: 12, backgroundColor: palette.surface, paddingHorizontal: 12, color: palette.foreground, fontFamily: family.normal, fontSize: type.sm },
  editSave: { width: 36, height: 36, borderRadius: 12, backgroundColor: palette.accent, alignItems: "center", justifyContent: "center" },
  editCancel: { width: 36, height: 36, borderRadius: 12, backgroundColor: palette.surface, alignItems: "center", justifyContent: "center" },
  dim: { opacity: 0.6 },

  actions: { marginTop: 6, flexDirection: "row", alignItems: "center", gap: 16 },
  action: { flexDirection: "row", alignItems: "center", gap: 4 },
  actionText: { color: palette.faint, fontFamily: family.medium, fontSize: type.xs },
  options: { marginLeft: "auto", width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },

  // border-t border-border bg-elevated px-5 pt-2, safe-area + 10 below.
  footer: { borderTopWidth: 1, borderTopColor: palette.border, backgroundColor: palette.elevated, paddingHorizontal: 20, paddingTop: 8 },
  offText: { paddingVertical: 14, textAlign: "center", color: palette.muted, fontFamily: family.semibold, fontSize: type.xs },

  gifs: { marginBottom: 8, height: 300 },
  replying: { marginBottom: 8, flexDirection: "row", alignItems: "center", gap: 8 },
  replyingText: { color: palette.muted, fontFamily: family.normal, fontSize: type.xs },
  replyingName: { color: palette.foreground, fontFamily: family.semibold },
  replyingClose: { marginLeft: "auto" },
  replyingX: { color: palette.faint, fontSize: type.sm },
  picked: { marginBottom: 8, flexDirection: "row", alignItems: "center", gap: 8 },
  pickedImage: { width: 64, height: 64, borderRadius: 12, borderWidth: 1, borderColor: palette.border },
  pickedRemove: { position: "absolute", right: -6, top: -6, width: 20, height: 20, borderRadius: 10, backgroundColor: palette.background, borderWidth: 1, borderColor: palette.border, alignItems: "center", justifyContent: "center" },
  pickedText: { flexShrink: 1, color: palette.muted, fontFamily: family.normal, fontSize: type.xs },

  composerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  tool: { width: 36, height: 36, borderRadius: 8, backgroundColor: palette.surface, alignItems: "center", justifyContent: "center" },
  gifTool: { width: undefined, paddingHorizontal: 8 },
  toolOn: { backgroundColor: palette.accent },
  gifText: { fontFamily: family.black, fontSize: 11, letterSpacing: 0.275 },
  input: { flex: 1, minWidth: 0, height: 40, borderRadius: 999, backgroundColor: palette.surface, paddingHorizontal: 16, color: palette.foreground, fontFamily: family.normal, fontSize: type.sm },
  send: { width: 40, height: 40, borderRadius: 13, backgroundColor: palette.accent, alignItems: "center", justifyContent: "center" },
  faded: { opacity: 0.4 },
  pressed: { transform: [{ scale: 0.9 }] },

  heldWrap: { flex: 1 },
  heldScrim: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0, 0, 0, 0.7)" },
  // The web's #262626 card, 22 round, 6 of padding: the comment's own
  // contents at their own size, so nothing moves when it lifts.
  heldCard: { position: "absolute", borderRadius: 22, backgroundColor: "#262626", padding: HELD_INSET, overflow: "hidden", shadowColor: "#000000", shadowOpacity: 0.6, shadowRadius: 22, shadowOffset: { width: 0, height: 18 }, elevation: 18 },
  heldRow: { flexDirection: "row", gap: 12 },
  heldWords: { flex: 1, minWidth: 0 },
  heldName: { color: palette.foreground, fontFamily: family.bold, fontSize: type.sm },
  heldImage: { marginTop: 6, width: "100%", height: 180, borderRadius: 14 },
  heldBody: { marginTop: 2, color: "rgba(255, 255, 255, 0.9)", fontFamily: family.normal, fontSize: 15, lineHeight: 24 },
  heldPicture: { marginTop: 2, flexDirection: "row", alignItems: "center", gap: 6 },
  heldPictureText: { color: palette.faint, fontFamily: family.normal, fontStyle: "italic", fontSize: 15 },
  heldMenu: { position: "absolute", gap: 8 },
  heldSheet: { borderRadius: 22, backgroundColor: "#262626", padding: 4, overflow: "hidden", shadowColor: "#000000", shadowOpacity: 0.6, shadowRadius: 22, shadowOffset: { width: 0, height: 18 }, elevation: 18 },
  // Deleting is a card apart, in its own colour: in one column with the rest
  // it was one more row to slide past.
  heldDanger: { backgroundColor: "#3a1d1d" },
  heldTile: { flexDirection: "row", alignItems: "center", gap: 14, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 10 },
  heldPressed: { transform: [{ scale: 0.98 }] },
  heldLabel: { fontFamily: family.semibold, fontSize: 15 },

  undoBar: {
    position: "absolute",
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    borderRadius: 999,
    backgroundColor: palette.elevated,
    borderWidth: 1,
    borderColor: palette.border,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  undoText: { color: palette.foreground, fontFamily: family.semibold, fontSize: type.xs },
  undoAction: { color: palette.accent, fontFamily: family.bold, fontSize: type.xs },

  retry: {
    marginTop: 24,
    backgroundColor: palette.accent,
    borderRadius: 999,
    paddingHorizontal: 22,
    minHeight: 44,
    minWidth: 120,
    alignItems: "center",
    justifyContent: "center",
  },
  retryText: { color: palette.accentInk, fontFamily: family.bold, fontSize: type.sm },
});
