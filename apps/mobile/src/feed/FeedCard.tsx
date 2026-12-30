import { useState } from "react";
import { FlatList, Image, Pressable, StyleSheet, Text, View, useWindowDimensions, type GestureResponderEvent } from "react-native";
import { MoreHorizontal, Bookmark, Play } from "lucide-react-native";
import { router } from "expo-router";
import { formatCount } from "@hypefy/core/format";
import { parsePoll } from "@hypefy/core/post-poll";
import { timeAgoShort } from "@hypefy/core/time";
import { palette, type, family } from "@/theme";
import { CommentIcon, ShareIcon, VerifiedStar, RehypeIcon } from "@/glyphs";
import { followLabel } from "@hypefy/core/follow";
import { Avatar } from "@/avatar";
import { AvatarFrame } from "@/cosmetics/AvatarFrame";
import { noteDone } from "@/feed/marks";
import { useFollowMark, useHypeMark, useMark, useRehypeMark, useSaveMark } from "@/feed/useMarks";
import { buzz, useHypePress } from "@/feed/useHypePress";
import { HypeStar } from "@/feed/HypeFx";
import { pairOfTaps } from "@/feed/hype-press";
import { Above } from "@/nav/Above";
import { HoldButton } from "@/nav/HoldButton";
import { useSaveMenus } from "@/library/useSaveMenus";
import { useQuickShare } from "@/share/useQuickShare";
import { toast } from "@/ui/toast";
import { PollBlock } from "@/feed/PollBlock";
import { RichWords } from "@/feed/RichWords";
import { TapStar } from "@/feed/TapStar";
import type { FeedPost } from "@/feed/load";
import { SafetyMenu } from "@/safety/SafetyMenu";
import { safetyRows } from "@/safety/menu";
import { PostMenu } from "@/own/PostMenu";
import type { FeedComment } from "@hypefy/core/feed-comment";
import { useWords } from "@/own/words";
import { CommentLine } from "@/feed/CommentLine";
import { PostCommentsSheet } from "@/feed/PostCommentsSheet";
import { useSheet } from "@/motion/SheetModal";
import type { Words } from "@/own/rows";
import { galleryHeight, slotsOf, stillOf } from "@/feed/post-view";
import { ShareSheet } from "@/share/ShareSheet";
import { PostPeek } from "@/feed/PostPeek";
import { openComments } from "@/feed/PeekFor";
import { PEEK_HOLD_MS } from "@/feed/peek";
import { Pulse } from "@/motion/Pulse";
import { RollingCount } from "@/motion/RollingCount";
import * as Haptics from "expo-haptics";

/**
 * One post in the feed, ported from the web's FeedCard.
 *
 * The web's card is 1,617 lines because it carries every interaction a
 * post has: hyping with particles, double-tap, the gallery, polls, the
 * comments sheet, the actions sheet, rehype, save, ghost share, edit,
 * impressions. This is the card's SHAPE and its figures — header, media,
 * actions, caption — with the measurements read off that file: gap-3 and
 * px-4 py-3 on the header, a 40 avatar, mx-4 and rounded-2xl on the media,
 * px-4 pt-3 with gap-5 between groups and gap-1.5 inside one, and the
 * icons at 23/22/21 as the web draws them.
 *
 * **All four actions work.** Hype, comments (their screen),
 * save (saved_posts, as the web's persistSave) and share. A hold on Share or
 * on the bookmark raises the web's menus. Share opens the
 * web's Send to sheet (src/share/ShareSheet), with every still of the post
 * and the one on screen, as the web's FeedCard passes them (15 Dec 2026).
 *
 * The media is the web's gallery: every slot of the post, swiped, at the
 * post's own shape (feedRatio), with the web's dots. A video slot draws
 * its poster with a play mark: playing clips inside the feed is not
 * ported yet.
 *
 * Hype, save, rehype, follow and the comment count are read from
 * feed/marks, not held here: the list throws this card away when it scrolls
 * off, and what you did to the post has to be there when it comes back. The web's
 * celebration is in feed/HypeFx: stars fly out of the one you press, it
 * snaps in two when you take the hype back, and two taps on the picture
 * hype it with the big star. They answer the press (useHypePress), so a
 * hype put back because the write failed plays nothing.
 *
 * `formatCount` and `timeAgoShort` come from @hypefy/core, so "1.2k" and
 * "5m" are formatted by the same code on both clients rather than by two
 * functions that round the same way today.
 */

/** The web's icon sizes, which are deliberately uneven. */
const HYPE = 23;
const REHYPE = 23;
const COMMENT = 22;
const SHARE = 21;
const SAVE = 21;
const AVATAR = 40;

const ignore = () => {};

/** Opens a profile, when there is a username to open. */
function openProfile(username: string | null | undefined) {
  if (!username) return;
  router.push({ pathname: "/u/[username]", params: { username } });
}

export function FeedCard({
  post,
  hyped = false,
  saved: savedAtFirst = false,
  rehyped: rehypedAtFirst = false,
  following: followingAtFirst = false,
  viewerId = null,
  onBlocked,
  topComment,
}: {
  post: FeedPost;
  hyped?: boolean;
  /** Whether the viewer had saved it when the feed was read. */
  saved?: boolean;
  /** You have rehyped it: the mark arrives lit. */
  rehyped?: boolean;
  /** You follow its author: the chip says Following. */
  following?: boolean;
  /** The signed-in user. Without it there is no menu: nobody to report as. */
  viewerId?: string | null;
  /** A block was written; the list drops this author's posts. */
  onBlocked?: (userId: string) => void;
  /**
   * The one comment shown under the post (his note 7), read once for the
   * whole page by the list. A card without one draws as it did before.
   */
  topComment?: FeedComment;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const hype = useHypeMark("post", post.id, post.user_id, {
    hyped,
    count: post.hype_count ?? 0,
  });
  const { fx, play, press: pressHype } = useHypePress(hype.state, hype.pending, hype.toggle);
  /** The big star over a double-tapped picture; a new number plays it again. */
  const [pop, setPop] = useState(0);
  const [isPair] = useState(pairOfTaps);
  /** Two taps on the picture only ever add a hype: on one you hyped they play the star again. */
  function tapped(e: GestureResponderEvent) {
    if (!viewerId || !isPair(e.nativeEvent.pageX, e.nativeEvent.pageY, Date.now())) return;
    setPop((n) => n + 1);
    if (!hype.state.hyped && !hype.pending) pressHype();
    else play("up");
  }
  const profile = post.profiles;
  const name = profile?.display_name || profile?.username || "Someone";
  const slots = slotsOf(post);
  // A guess until the picture is measured, so the card is its full height from its first draw.
  const screen = useWindowDimensions();
  const [width, setWidth] = useState(screen.width - styles.media.marginHorizontal * 2);
  const [page, setPage] = useState(0);
  const save = useSaveMark(post.id, viewerId, savedAtFirst);
  const saved = save.on;
  const { on: rehyped, count: rehypeCount, pending: rehypePending, toggle: toggleRehyped } = useRehypeMark(post.id, viewerId, {
    on: rehypedAtFirst,
    count: post.repost_count ?? 0,
  });
  const commentCount = useMark("post", post.id, "comments", post.comment_count ?? 0);

  function toggleRehype() {
    const went = toggleRehyped();
    if (went) buzz(went);
  }

  function toggleSave() {
    if (save.toggle()) void Haptics.selectionAsync();
  }

  const [shareOpen, setShareOpen] = useState(false);
  /**
   * The comments, as a sheet over the feed with the post standing above it
   * (his notes 3 and 7), where they used to be a screen of their own. The
   * screen stays for everything that links to a post's comments from
   * elsewhere, such as a notification.
   */
  const [talkOpen, setTalkOpen] = useState(false);
  const talkSheet = useSheet(talkOpen, () => setTalkOpen(false));

  /*
   * What a hold on Share and on the bookmark raises, as on the Shots rail: a
   * row of faces to send to, and your playlists. They are drawn over the
   * whole app (nav/Above). The list under them needs no telling to hold
   * still: a press on either button never scrolls it (HoldButton `still`).
   */
  const say = (text: string, kind?: "success" | "error") => void toast(text, kind);
  const saveMenus = useSaveMenus({
    target: { post: post.id },
    userId: viewerId,
    saved,
    setSaved: save.note,
    persist: (next) => {
      void Haptics.selectionAsync();
      return save.persist(next);
    },
    onHold: ignore,
    say,
    iconSize: SAVE,
  });
  const quickShare = useQuickShare({
    viewerId,
    kind: "post",
    id: post.id,
    near: true,
    align: "start",
    imageCount: slots.length,
    slide: page,
    onOpenSheet: () => setShareOpen(true),
    onHold: ignore,
    say,
  });
  /** The picture a hold lifted out of the card (web peekSrc). It shares the card's own state. */
  const [peeked, setPeeked] = useState<string | null>(null);

  const target = {
    type: "post" as const,
    id: post.id,
    authorId: post.user_id,
    username: profile?.username,
  };
  const own = !!viewerId && viewerId === post.user_id;
  const hasMenu = own || safetyRows(target, viewerId).length > 0;
  /** The words, as you last rewrote them here (web liveCaption, liveBody). */
  const words = useWords(post.id, post);
  const poll = parsePoll(post.poll);

  /*
   * The post's AUTHOR goes with it: create_comment writes the notification
   * and needs to know who to tell. It refuses to post without one rather
   * than guessing.
   */
  const talk = talkOpen && (
    <PostCommentsSheet
      sheet={talkSheet}
      post={post.id}
      owner={post.user_id}
      onCount={(n) => noteDone("post", post.id, { comments: n })}
      stage={{
        thumb: stillOf(slots[page]) ?? stillOf(slots[0]) ?? null,
        name,
        caption: words.caption || words.body || null,
        avatarHue: profile?.avatar_hue ?? null,
        avatarSrc: profile?.avatar_url ?? null,
      }}
    />
  );

  // Inside the peek while that is open: a sheet beside a Modal opens under it on iOS.
  const share = shareOpen && (
    <ShareSheet
      open={shareOpen}
      onClose={() => setShareOpen(false)}
      kind="post"
      id={post.id}
      imageUrls={slots.map((slot) => stillOf(slot) ?? "")}
      initialSlide={page}
    />
  );

  return (
    <View style={styles.card}>
      {/* Header */}
      <View style={styles.head}>
        {/*
         * Their face takes you to them, as it does on the web — where the
         * same tap goes to their Show while one is live. Shows are not
         * ported, so this always goes to the profile, which is the web's
         * own fallback rather than a different destination.
         *
         * Disabled when the author has no username: /u/[username] has
         * nothing to resolve, and a tap that lands on "no such profile"
         * is worse than one that does nothing.
         */}
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`${name}'s profile`}
          disabled={!profile?.username}
          onPress={() => openProfile(profile?.username)}
          style={({ pressed }) => [pressed && styles.pressed]}
        >
          <AvatarFrame wearer={profile} size={AVATAR}>
            <Avatar name={name} hue={profile?.avatar_hue ?? 200} size={AVATAR} src={profile?.avatar_url} />
          </AvatarFrame>
        </Pressable>
        <View style={styles.who}>
          {/*
           * Plain, as the web's card is, and its reason is worth keeping:
           * a name font and a glow are for the places a person is the
           * subject. Six different faces down one scroll reads as six
           * different apps.
           */}
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`${name}'s profile`}
            disabled={!profile?.username}
            onPress={() => openProfile(profile?.username)}
            style={styles.nameTap}
          >
            <Text style={styles.name} numberOfLines={1}>
              {name}
            </Text>
          </Pressable>
          {profile?.is_verified && <VerifiedStar size={14} />}
          <Text style={styles.when}>· {timeAgoShort(post.created_at)}</Text>
        </View>
        {/* Follow, beside the ⋯; never on your own post. */}
        {viewerId && viewerId !== post.user_id && <FollowChip targetId={post.user_id} following={followingAtFirst} />}
        {/*
         * Report and block, which Play's user-generated-content policy
         * requires on every post. On your own it opens the owner's menu
         * (own/PostMenu): share, edit, pin, comments, archive, delete.
         */}
        {hasMenu ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="More options"
            hitSlop={6}
            onPress={() => setMenuOpen(true)}
            style={({ pressed }) => [styles.menu, pressed && styles.pressed]}
          >
            <MoreHorizontal size={20} color={palette.muted} />
          </Pressable>
        ) : (
          <View style={styles.menu} />
        )}
      </View>
      {own ? (
        <PostMenu
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          postId={post.id}
          loaded={post}
          words={words}
          onShare={() => setShareOpen(true)}
        />
      ) : hasMenu && (
        <SafetyMenu
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          target={target}
          viewerId={viewerId}
          onBlocked={onBlocked}
        />
      )}

      {/* Media: the web's gallery */}
      {slots.length > 0 && (
        <View style={styles.media} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {width > 0 && (
            <FlatList
              data={slots}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              keyExtractor={(_, i) => String(i)}
              onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
              renderItem={({ item, index }) => {
                const still = stillOf(item);
                return (
                  <Pressable
                    accessible={false}
                    onPress={tapped}
                    delayLongPress={PEEK_HOLD_MS}
                    onLongPress={() => {
                      if (!still) return;
                      void Haptics.selectionAsync();
                      setPeeked(still);
                    }}
                    style={{ width, height: galleryHeight(width, post.aspect_ratio) }}
                  >
                    {still && (
                      <Image
                        source={{ uri: still }}
                        style={StyleSheet.absoluteFill}
                        resizeMode="cover"
                        alt={item.alt ?? (slots.length > 1 ? `Photo ${index + 1} of ${slots.length} from ${name}` : `Photo from ${name}`)}
                      />
                    )}
                    {item.kind === "video" && (
                      <View style={styles.play}>
                        <Play size={18} color="#fff" fill="#fff" />
                      </View>
                    )}
                  </Pressable>
                );
              }}
            />
          )}
          <TapStar n={pop} />
          {slots.length > 1 && (
            <View style={styles.dots} pointerEvents="none">
              {slots.map((_, i) => (
                <View key={i} style={[styles.dot, i === page && styles.dotOn]} />
              ))}
            </View>
          )}
        </View>
      )}

      {/* Actions */}
      <View style={styles.actions}>
        <View style={styles.group}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hype.state.hyped ? "Remove your hype" : "Hype this post"}
            accessibilityState={{ selected: hype.state.hyped, busy: hype.pending }}
            hitSlop={8}
            onPress={pressHype}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          >
            <HypeStar size={HYPE} hyped={hype.state.hyped} color={palette.foreground} fx={fx} spray={9} />
            <Text style={[styles.count, hype.state.hyped && styles.countOn]}>
              {formatCount(hype.state.count)}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Comments, ${formatCount(commentCount)}`}
            hitSlop={8}
            onPress={() => setTalkOpen(true)}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          >
            <CommentIcon size={COMMENT} color={palette.foreground} strokeWidth={2.2} />
            <Text style={styles.count}>{formatCount(commentCount)}</Text>
          </Pressable>
          <HoldButton label="Share" hint="Hold to send to a friend" still hitSlop={8} {...quickShare.press} style={styles.action}>
            <ShareIcon size={SHARE} color={palette.foreground} />
            {(post.share_count ?? 0) > 0 && <Text style={styles.count}>{formatCount(post.share_count ?? 0)}</Text>}
          </HoldButton>
        </View>
        <View style={styles.group}>
          {/* Rehype sits with Save, as on the web: both pass the post on or keep it. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={rehyped ? "Rehyped. Tap to undo" : "Rehype"}
            accessibilityState={{ selected: rehyped, busy: rehypePending }}
            disabled={!viewerId}
            hitSlop={8}
            onPress={toggleRehype}
            style={({ pressed }) => [styles.action, pressed && styles.pressed, rehypePending && styles.busy]}
          >
            <RehypeIcon size={REHYPE} active={rehyped} color={palette.foreground} />
            {rehypeCount > 0 && <RollingCount value={rehypeCount} style={[styles.count, rehyped && styles.countRehyped]} />}
          </Pressable>
          <HoldButton
            label={saved ? "In your Library. Tap for playlists, hold to file" : "Save"}
            hint="Hold for your playlists"
            selected={saved}
            still
            hitSlop={8}
            {...saveMenus.press}
            style={styles.action}
          >
            <Pulse on={saved} as="fill">
              <Bookmark size={SAVE} strokeWidth={2.2} color={saved ? palette.accent : palette.foreground} fill={saved ? palette.accent : "none"} />
            </Pulse>
          </HoldButton>
        </View>
      </View>

      {/* Caption */}
      {words.caption || words.body ? <Caption words={words} username={profile?.username} name={name} /> : null}

      {/* What someone said about it, if anyone has (his note 7). */}
      {topComment ? <CommentLine comment={topComment} onOpen={() => setTalkOpen(true)} /> : null}

      {poll && <PollBlock postId={post.id} poll={poll} viewerId={viewerId} isOwn={own} />}

      {peeked && (
        <PostPeek
          kind="post"
          image={peeked}
          ratio={post.aspect_ratio}
          caption={words.caption}
          hype={hype.state}
          onHype={hype.toggle}
          hypeBusy={hype.pending}
          commentCount={commentCount}
          onComment={() => {
            setPeeked(null);
            openComments("post", post.id, post.user_id);
          }}
          onShare={() => setShareOpen(true)}
          rehyped={rehyped}
          rehypeCount={rehypeCount}
          onRehype={toggleRehype}
          saved={saved}
          onSave={toggleSave}
          onClose={() => setPeeked(null)}
        >
          {share}
        </PostPeek>
      )}
      {talk}
      {!peeked && share}
      {quickShare.overlay && <Above>{quickShare.overlay}</Above>}
      {saveMenus.layer && <Above>{saveMenus.layer}</Above>}
      {saveMenus.editor}
    </View>
  );
}

const styles = StyleSheet.create({
  // border-b border-border/50 pb-3
  card: {
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(42, 42, 42, 0.5)",
  },

  // flex items-center gap-3 px-4 py-3
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  // min-w-0 flex-1 items-center gap-1
  who: { flex: 1, flexDirection: "row", alignItems: "center", gap: 4 },
  // The name's own tap target, which must not grow the row: it shrinks
  // with the name rather than claiming the whole remaining width, so the
  // timestamp beside it stays beside it.
  nameTap: { flexShrink: 1 },
  name: {
    color: palette.foreground,
    fontFamily: family.semibold,
    fontSize: type.sm, // text-sm
    flexShrink: 1,
  },
  // ml-1 text-xs text-faint
  when: { marginLeft: 4, color: palette.faint, fontFamily: family.normal, fontSize: type.xs },
  // -mr-1 h-10 w-10, centred
  menu: {
    marginRight: -4,
    height: 40,
    width: 40,
    alignItems: "center",
    justifyContent: "center",
  },

  // mx-4 overflow-hidden rounded-2xl
  media: {
    marginHorizontal: 16,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: palette.elevated,
  },
  // absolute bottom-2.5 flex justify-center gap-1.5; h-1.5, w-1.5 bg-white/50, on w-4 bg-white
  dots: { position: "absolute", left: 0, right: 0, bottom: 10, flexDirection: "row", justifyContent: "center", gap: 6 },
  dot: { height: 6, width: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.5)" },
  dotOn: { width: 16, backgroundColor: "#fff" },
  play: {
    position: "absolute",
    right: 10,
    top: 10,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.5)",
    padding: 6,
  },

  // flex items-center justify-between px-4 pt-3
  actions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  group: { flexDirection: "row", alignItems: "center", gap: 20 }, // gap-5
  action: { flexDirection: "row", alignItems: "center", gap: 6 }, // gap-1.5
  // active:scale-90, which is what the web's own hype button presses to.
  pressed: { transform: [{ scale: 0.9 }] },
  count: {
    color: palette.foreground,
    fontFamily: family.semibold,
    fontSize: type.sm, // text-sm font-semibold
    fontVariant: ["tabular-nums"], // tabular-nums
  },
  // text-hype once it is yours, as the web's count turns.
  countOn: { color: palette.hype },
  countRehyped: { color: palette.accent },
  busy: { opacity: 0.7 },

  // px-4 pt-2 text-sm leading-snug
  captionBox: { paddingHorizontal: 16, paddingTop: 8 },
  caption: {
    color: palette.foreground,
    fontFamily: family.normal,
    fontSize: type.sm,
    lineHeight: 19.6, // leading-snug on 14px
  },
  captionName: { fontFamily: family.semibold },
  // mt-1 text-foreground/85
  body: { marginTop: 4, color: "rgba(255, 255, 255, 0.85)" },
  // mt-0.5 text-sm font-semibold text-muted
  more: { marginTop: 2, color: palette.muted, fontFamily: family.semibold, fontSize: type.sm },

  // FollowButton mini, hollow: rounded-[10px] px-3 py-1.5 text-[11.5px] font-extrabold -mr-0.5
  chip: { marginRight: -2, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6, alignItems: "center" },
  chipHollow: { borderColor: "rgba(255, 255, 255, 0.62)" },
  chipQuiet: { borderColor: palette.border },
  chipPressed: { transform: [{ scale: 0.95 }] },
  chipPending: { opacity: 0.6 },
  chipText: { color: palette.muted, fontFamily: family.extrabold, fontSize: 11.5 },
  // The words not being said still hold their width, as the web's invisible grid cells do.
  chipHidden: { height: 0, opacity: 0 },
});

/**
 * The caption, as the web's: "@username" in semibold, then the words, two
 * lines then "more"; the body under it a shade lighter (text-foreground/85).
 */
function Caption({ words, username, name }: { words: Words; username: string | null | undefined; name: string }) {
  const [open, setOpen] = useState(false);
  const [clamped, setClamped] = useState(false);
  const hasBoth = Boolean(words.caption) && Boolean(words.body);
  return (
    <View style={styles.captionBox}>
      {words.caption ? (
        <Text
          style={styles.caption}
          numberOfLines={open ? undefined : 2}
          onTextLayout={(e) => {
            if (!open && e.nativeEvent.lines.length > 2) setClamped(true);
          }}
        >
          <Text style={styles.captionName} onPress={() => openProfile(username)}>
            {username ? `@${username}` : name}
          </Text>{" "}
          <RichWords text={words.caption} />
        </Text>
      ) : null}
      {words.body && (open || !words.caption) ? (
        <Text style={[styles.caption, styles.body]} numberOfLines={open ? undefined : 2}>
          <RichWords text={words.body} />
        </Text>
      ) : null}
      {(clamped || open || hasBoth) && (
        <Text style={styles.more} onPress={() => setOpen((v) => !v)} accessibilityRole="button">
          {open ? "less" : "more"}
        </Text>
      )}
    </View>
  );
}

/**
 * The web's FollowButton, variant "mini", hollow. Follow has a white/62
 * border and muted text; Following and Requested the plain border. All
 * three words are laid in the chip so it is one width whatever it says.
 *
 * Nothing at all once you follow, as on the web: in a feed largely made of
 * people you follow, the audit found a box saying so on nearly every card.
 * A sent request stays, because it can be taken back, and unfollowing is in
 * the ⋯ menu.
 */
function FollowChip({ targetId, following }: { targetId: string; following: boolean }) {
  const { state, pending, toggle } = useFollowMark(targetId, following ? "following" : "none");
  const label = followLabel(state);

  if (state === "following") return null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={pending}
      onPress={toggle}
      style={({ pressed }) => [
        styles.chip,
        state === "none" ? styles.chipHollow : styles.chipQuiet,
        pressed && styles.chipPressed,
        pending && styles.chipPending,
      ]}
    >
      {["Follow", "Following", "Requested"].map((w) => (
        <Text key={w} style={[styles.chipText, w !== label && styles.chipHidden]} importantForAccessibility="no">
          {w}
        </Text>
      ))}
    </Pressable>
  );
}
