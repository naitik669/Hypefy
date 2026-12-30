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

  it("the thumbnail is 92 square in the sheet's own header", () => {
    const { tallTop, thumbnail } = stageFrames(412, 892, true);
    // The sheet pulled all the way up leaves 6% of the screen above it.
    expect(Math.round(tallTop)).toBe(54);
    expect(thumbnail).toEqual({ left: 16, top: tallTop + 68, width: 92, height: 92, radius: 18 });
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
  it("moves between the thumbnail and the standing post, and nothing in between is guessed", () => {
    expect(STAGE).toContain("stageFrames(width, height, !!post.thumb)");
    for (const pair of [
      "left: between(thumbnail.left, standing.left)",
      "top: between(thumbnail.top, standing.top)",
      "width: between(thumbnail.width, standing.width)",
      "height: between(thumbnail.height, standing.height)",
      "borderRadius: between(thumbnail.radius, standing.radius)",
    ])
      expect(STAGE, pair).toContain(pair);
  });

  it("hands over once, so the two names never show together", () => {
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
