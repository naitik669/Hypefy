import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  STAGE_FULL,
  STAGE_HANDOVER,
  STAGE_REST_PHOTO,
  STAGE_REST_WORDS,
  stageFrames,
} from "@hypefy/core/comment-stage";

/** The post above its comments on the phone (his notes 3 and 7). */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
const STAGE = code("apps/mobile/src/feed/CommentStage.tsx");
const SHEET = code("apps/mobile/src/feed/PostCommentsSheet.tsx");
const CARD = code("apps/mobile/src/feed/FeedCard.tsx");

describe("where the post stands, and what it becomes", () => {
  /** The design canvas: 412 x 892, the sheet's top edge at 412 under a photo. */
  it("leaves the photo the room it was drawn with", () => {
    const { restTop, standing } = stageFrames(412, 892, true);
    expect(Math.round(restTop)).toBe(412);
    expect(standing.left).toBe(16);
    expect(standing.top).toBe(66);
    expect(standing.width).toBe(380);
    // 330 in the drawing: the room between the photo and the resting sheet.
    expect(Math.round(standing.height)).toBe(330);
    expect(standing.radius).toBe(28);
  });

  it("a post of words alone needs less room, so the sheet rests higher up", () => {
    expect(Math.round(stageFrames(412, 892, false).restTop)).toBe(250);
    expect(stageFrames(412, 892, false).restTop).toBeLessThan(stageFrames(412, 892, true).restTop);
  });

  it("the card inside the sheet is 108 tall, with an 88 square photo", () => {
    const { tallTop, card } = stageFrames(412, 892, true);
    // The sheet pulled all the way up leaves 6% of the screen above it.
    expect(Math.round(tallTop)).toBe(54);
    expect(card).toEqual({ height: 108, photo: 88 });
    // It is laid out by the sheet, so it has no place on the screen of its
    // own: that is what put the old thumbnail on top of the first comment.
    expect(Object.keys(stageFrames(412, 892, true))).toEqual(["restTop", "tallTop", "standing", "card"]);
  });

  it("holds on a taller screen: the photo still ends above the sheet", () => {
    const { restTop, standing } = stageFrames(430, 1200, true);
    expect(standing.top + standing.height).toBe(restTop - 16);
    expect(standing.width).toBe(430 - 32);
  });

  it("the numbers are one set, not two", () => {
    expect([STAGE_REST_PHOTO, STAGE_REST_WORDS, STAGE_FULL, STAGE_HANDOVER]).toEqual([0.538, 0.72, 0.94, 0.4]);
    // The website reads them too, through the same module.
    expect(code("src/components/feed/CommentStage.tsx")).toContain('from "@hypefy/core/comment-stage"');
    expect(code("src/components/feed/CommentsSheet.tsx")).toContain(
      "rest={stage ? (stage.thumb ? STAGE_REST_PHOTO : STAGE_REST_WORDS) : undefined}",
    );
  });
});

describe("the phone draws it from those frames", () => {
  it("the floating layer holds the standing post alone, where the frame puts it", () => {
    expect(STAGE).toContain("stageFrames(width, height, !!post.thumb)");
    for (const part of ["left: standing.left,", "top: standing.top,", "width: standing.width,", "height: standing.height,"])
      expect(STAGE, part).toContain(part);
    // Nothing of it travels into the sheet any more.
    expect(STAGE).not.toContain("thumbnail");
    expect(STAGE).not.toContain("STAGE_BAND");
  });

  it("the card is a real part of the sheet, which lays the comments out under it", () => {
    expect(STAGE).toContain("export function StageCard({ post, t }");
    expect(STAGE).toContain("Animated.multiply(grown, STAGE_CARD)");
    expect(SHEET).toContain("pinned={<StageCard post={stage} t={t} />}");
    const view = code("apps/mobile/src/comments/CommentsView.tsx");
    expect(view).toContain("{pinned}");
    // 31 Dec, his edit of the drawing: the card first, then the count, then
    // the thread. Never over any of them.
    expect(view.indexOf("{pinned}")).toBeGreaterThan(view.indexOf("styles.grip"));
    expect(view.indexOf("{pinned}")).toBeLessThan(view.indexOf("styles.sheetTitle"));
    expect(view.indexOf("styles.sheetTitle")).toBeLessThan(view.indexOf("<FlatList"));
  });

  it("hands over once, so the post and its card never show together", () => {
    expect(STAGE).toContain("inputRange: [0, STAGE_HANDOVER, 1], outputRange: [1, 0, 0]");
    expect(STAGE).toContain("inputRange: [0, STAGE_HANDOVER, STAGE_HANDOVER * 2, 1],");
    expect(STAGE).toContain("outputRange: [0, 0, 1, 1],");
  });

  it("the post takes no touches: the comments are what you are reading", () => {
    expect(STAGE).toContain('<View pointerEvents="none" style={StyleSheet.absoluteFill}>');
  });

  it("the sheet stands at the resting height the post needs, and snaps to the full one", () => {
    expect(SHEET).toContain("const rest = stage.thumb ? STAGE_REST_PHOTO : STAGE_REST_WORDS;");
    expect(SHEET).toContain("outputRange: [height * STAGE_FULL, height * rest],");
    expect(SHEET).toContain("if (g.dy < -PULL) setTall(true);");
  });

  it("a reduced-motion phone is put straight into the new shape, not walked there", () => {
    expect(SHEET).toContain("if (reduce) {");
    expect(SHEET).toContain("t.setValue(to);");
  });
});

describe("opening them from the feed", () => {
  it("the comments button raises the sheet over the feed, not a screen of its own", () => {
    expect(CARD).toContain("onPress={() => setTalkOpen(true)}");
    expect(CARD).not.toContain('pathname: "/post/[id]/comments"');
    expect(CARD).toContain("const talkSheet = useSheet(talkOpen, () => setTalkOpen(false));");
  });

  it("the post on the stage is the picture you were looking at, and its own words", () => {
    const stage = CARD.slice(CARD.indexOf("<PostCommentsSheet"), CARD.indexOf("/>", CARD.indexOf("<PostCommentsSheet")));
    expect(stage).toContain("thumb: stillOf(slots[page]) ?? stillOf(slots[0]) ?? null");
    expect(stage).toContain("caption: words.caption || words.body || null");
    expect(stage).toContain("owner={post.user_id}");
  });

  it("the count on the card follows what the sheet counted", () => {
    expect(CARD).toContain('onCount={(n) => noteDone("post", post.id, { comments: n })}');
  });

  it("the screen stays for everything that links to a post's comments", () => {
    expect(code("apps/mobile/app/post/[id]/comments.tsx")).toContain("<CommentsView");
  });
});
