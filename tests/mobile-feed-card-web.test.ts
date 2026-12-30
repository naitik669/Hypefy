import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { loadRehyped } from "../apps/mobile/src/feed/post-view";

/**
 * The phone's feed card against the web's FeedCard (14 Dec 2026, after
 * Naitik's first look on a device): the Follow chip, the rehype mark, the
 * saved mark in lime, the share count only when there is one, the time in
 * small faint type, and the caption led by @username.
 */

const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const web = strip(readFileSync("src/components/feed/FeedCard.tsx", "utf8"));
const followWeb = strip(readFileSync("src/components/profile/FollowButton.tsx", "utf8"));
const card = strip(readFileSync("apps/mobile/src/feed/FeedCard.tsx", "utf8"));
const home = strip(readFileSync("apps/mobile/app/(tabs)/home.tsx", "utf8"));

describe("the header", () => {
  it("the time is ml-1 text-xs text-faint", () => {
    expect(web).toMatch(/<span className="ml-1 text-xs text-faint">\s*· \{timeAgoShort\(post\.created_at\)\}/);
    expect(card).toMatch(/when: \{ marginLeft: 4, color: palette\.faint, fontFamily: family\.normal, fontSize: type\.xs \}/);
  });

  it("Follow sits beside the ⋯, never on your own post, and goes once you follow", () => {
    // The audit found it on nearly every card in a feed of people you
    // follow: both clients now drop it, keeping a request you can take back.
    expect(web).toMatch(/\{uid && uid !== post\.user_id && \(!following \|\| requested\) && \(\s*<FollowButton/);
    expect(card).toContain('if (state === "following") return null;');
    expect(card).toMatch(/\{viewerId && viewerId !== post\.user_id && <FollowChip targetId=\{post\.user_id\} following=\{followingAtFirst\} \/>\}/);
    expect(home).toMatch(/following=\{following\.has\(item\.post\.user_id\)\}/);
  });

  it("the chip is the web's mini, hollow", () => {
    expect(followWeb).toMatch(/"rounded-\[10px\] px-3 py-1\.5 text-\[11\.5px\] font-extrabold active:scale-95"/);
    expect(followWeb).toMatch(/"border border-white\/\[0\.62\] bg-transparent text-muted hover:text-foreground"/);
    expect(card).toMatch(/chip: \{ marginRight: -2, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6, alignItems: "center" \}/);
    expect(card).toMatch(/chipHollow: \{ borderColor: "rgba\(255, 255, 255, 0\.62\)" \}/);
    expect(card).toMatch(/chipText: \{ color: palette\.muted, fontFamily: family\.extrabold, fontSize: 11\.5 \}/);
    expect(card).toMatch(/state === "none" \? styles\.chipHollow : styles\.chipQuiet/);
  });

  it("the chip uses core's follow rules and puts itself back when refused", () => {
    // 25 Dec 2026: one state per author, driven on the real card in tests/mobile-feed-marks.
    expect(card).toMatch(/useFollowMark\(targetId, following \? "following" : "none"\)/);
    const marks = strip(readFileSync("apps/mobile/src/feed/useMarks.ts", "utf8"));
    expect(marks).toMatch(/import \{ followAction, optimisticFollow, settleFollow, type FollowState \} from "@hypefy\/core\/follow";/);
  });
});

describe("the actions", () => {
  it("the share count shows only when there is one", () => {
    expect(web).toMatch(/\(\(post as any\)\.share_count \?\? 0\) > 0 &&/);
    expect(card).toMatch(/\{\(post\.share_count \?\? 0\) > 0 && <Text style=\{styles\.count\}>/);
  });

  it("rehype sits with save, 23, its count only when there is one, lime when yours", () => {
    expect(web).toMatch(/<RehypeIcon size=\{23\} active=\{rehyped\}/);
    expect(card).toMatch(/const REHYPE = 23;/);
    expect(card).toMatch(/<RehypeIcon size=\{REHYPE\} active=\{rehyped\} color=\{palette\.foreground\} \/>\s*\{rehypeCount > 0 &&/);
    expect(card).toMatch(/countRehyped: \{ color: palette\.accent \}/);
    expect(home).toMatch(/rehyped=\{rehyped\.has\(item\.post\.id\)\}/);
  });

  it("a refused rehype puts the mark and the count back", () => {
    // 25 Dec 2026: through feed/marks, driven on the real card in tests/mobile-feed-marks.
    const marks = strip(readFileSync("apps/mobile/src/feed/useMarks.ts", "utf8"));
    // The kind is an argument now, because a Shot card in the feed rehypes
    // through the same hook; a post card leaves it at its "post" default.
    expect(marks).toMatch(/await setRehype\(supabase as never, viewerId, kind, postId, !on, null\)/);
    expect(marks).toContain('kind: "post" | "shot" = "post",');
  });
});

describe("the caption", () => {
  it("leads with @username in semibold, clamped to two lines then more", () => {
    expect(web).toMatch(/\{username \? `@\$\{username\}` : name\}/);
    expect(web).toMatch(/clampClass="line-clamp-2"/);
    expect(card).toMatch(/<Text style=\{styles\.captionName\} onPress=\{\(\) => openProfile\(username\)\}>\s*\{username \? `@\$\{username\}` : name\}/);
    expect(card).toMatch(/numberOfLines=\{open \? undefined : 2\}/);
    expect(card).toMatch(/\{open \? "less" : "more"\}/);
  });
});

describe("loadRehyped", () => {
  function fake(answer: { data: unknown; error: { message: string } | null }) {
    const asked: unknown[] = [];
    const c = {
      from: (t: string) => ({
        select: (cols: string) => ({
          eq: (col: string, v: string) => ({
            in: async (col2: string, ids: string[]) => {
              asked.push([t, cols, col, v, col2, ids]);
              return answer;
            },
          }),
        }),
      }),
    };
    return { c, asked };
  }

  it("reads your reposts among these posts", async () => {
    const f = fake({ data: [{ post_id: "p1" }], error: null });
    expect(await loadRehyped(f.c as never, "u1", ["p1", "p2"])).toEqual(new Set(["p1"]));
    expect(f.asked).toEqual([["reposts", "post_id", "user_id", "u1", "post_id", ["p1", "p2"]]]);
  });

  it("asks nothing for no posts, and a refusal is said, not swallowed", async () => {
    const none = fake({ data: [], error: null });
    expect(await loadRehyped(none.c as never, "u1", [])).toEqual(new Set());
    expect(none.asked).toEqual([]);
    await expect(loadRehyped(fake({ data: null, error: { message: "denied" } }).c as never, "u", ["p"])).rejects.toThrow(/reposts: denied/);
  });
});
