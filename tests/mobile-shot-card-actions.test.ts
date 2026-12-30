import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The Shot card in the phone's feed, which had only a star (30 Dec 2026).
 *
 * From the Home audit, its highest-harm app finding after the feed switch:
 * no comment, share, rehype, save or ⋯ on the card, so no Report or Block
 * on it either, which Play's policy on user-generated content requires.
 * Everything but ⋯ could be reached by holding the card, which nobody
 * discovers.
 */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
const CARD = code("apps/mobile/src/feed/ShotFeedCard.tsx");
const POST = code("apps/mobile/src/feed/FeedCard.tsx");
const HOME = code("apps/mobile/app/(tabs)/home.tsx");
const MARKS = code("apps/mobile/src/feed/useMarks.ts");

describe("the row on a Shot card", () => {
  it("has the post card's five controls, in the post card's two groups", () => {
    const row = CARD.slice(CARD.indexOf("<View style={styles.actions}>"), CARD.indexOf("{shot.caption ?"));
    for (const part of ["<HypeStar", "<CommentIcon", "<ShareIcon", "<RehypeIcon", "<Bookmark"]) expect(row, part).toContain(part);
    expect([...row.matchAll(/<View style=\{styles\.group\}>/g)]).toHaveLength(2);
    // The same arrangement the post card uses, for the same reason.
    expect(CARD).toContain('justifyContent: "space-between"');
    expect(POST).toContain('group: { flexDirection: "row", alignItems: "center", gap: 20 }');
  });

  it("each one is labelled the way the post card labels it", () => {
    expect(CARD).toContain("accessibilityLabel={`Comments, ${formatCount(commentCount)}`}");
    expect(CARD).toContain('accessibilityLabel={rehyped ? "Rehyped. Tap to undo" : "Rehype"}');
    expect(CARD).toContain('label={saved ? "In your Library. Tap for playlists, hold to file" : "Save"}');
    expect(CARD).toContain('<HoldButton label="Share" hint="Hold to send to a friend"');
  });

  it("and the ⋯ is there, which is Report and Block", () => {
    expect(CARD).toContain('accessibilityLabel="More options"');
    expect(CARD).toContain("<SafetyMenu open={menuOpen}");
    expect(CARD).toContain('const target = { type: "shot" as const, id: shot.id, authorId: shot.user_id');
    expect(CARD).toContain("safetyRows(target, viewerId).length > 0");
  });

  it("holding Share and the bookmark raises the same two menus as a post's", () => {
    expect(CARD).toContain('kind: "shot",');
    expect(CARD).toContain("target: { shot: shot.id },");
    expect(CARD).toContain("{quickShare.overlay && <Above>{quickShare.overlay}</Above>}");
    expect(CARD).toContain("{saveMenus.layer && <Above>{saveMenus.layer}</Above>}");
  });

  it("the comments open over it with the Shot's own poster above them", () => {
    expect(CARD).toContain('target="shot"');
    expect(CARD).toContain("thumb: shot.poster_url ?? null,");
    expect(code("apps/mobile/src/feed/PostCommentsSheet.tsx")).toContain("target = \"post\",");
    expect(code("apps/mobile/src/feed/PostCommentsSheet.tsx")).toContain("target={target}");
  });
});

describe("what it is told to start from", () => {
  it("hyped, saved and rehyped, read in the one go the feed already made", () => {
    expect(HOME).toContain("const marks = await loadShotViewer(supabase as never, user.id, shots.map((s) => s.id));");
    expect(HOME).toContain("shotsHyped: marks.hyped, shotsSaved: marks.saved, shotsRehyped: marks.rehyped");
    expect(HOME).toContain("saved={shotsSaved.has(item.shot.id)}");
    expect(HOME).toContain("rehyped={shotsRehyped.has(item.shot.id)}");
  });

  it("and writes through the same marks a post does, against the Shot's own tables", () => {
    expect(MARKS).toContain('kind: "post" | "shot" = "post",');
    expect(MARKS).toContain("const on = useMark(kind, postId, \"rehyped\", initial.on);");
    expect(MARKS).toContain("await setRehype(supabase as never, viewerId, kind, postId, !on, null)");
    expect(MARKS).toContain('kind === "shot"');
    expect(MARKS).toContain("setShotSaved(supabase as never, viewerId, postId, next)");
    expect(MARKS).toContain("noteDone(kind, postId, { saved })");
  });
});
