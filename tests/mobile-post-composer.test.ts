import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import type { PhotoBucket, Prepared } from "../apps/mobile/src/create/photo-prep";
import {
  COMMENTS_STILL_ON,
  EMPTY_MESSAGE,
  publishPost,
  type PublishClient,
} from "../apps/mobile/src/create/post";
import {
  STEPS,
  canPost,
  centreCrop,
  fitPhoto,
  heroSize,
  leaveCopy,
  postAspect,
  previewLine,
} from "../apps/mobile/src/create/compose";
import { loadTopics, type TopicsClient } from "../apps/mobile/src/create/topics";
import { MAX_AR, MIN_AR, POST_SHAPES, cleanPoll, shapeBox } from "../packages/core/src/post-compose";
import { STARTERS, availableTopics, mergeTopics } from "../packages/core/src/topic-suggest";

/**
 * The phone's post composer, matched to the web's PostComposer (14 Dec).
 *
 * What a post carries is driven: publishPost with a fake client, the pure
 * helpers in src/create/compose.ts, the topic loader, and the pieces moved
 * into core. Only what cannot be run — the JSX and its styles — is read.
 */

const SCREEN = "apps/mobile/app/create/post.tsx";
const WEB = "src/components/post/PostComposer.tsx";
const WEB_TOPICS = "src/components/post/TopicSuggestions.tsx";

/** Block comments first, then {} left behind in JSX, then line comments. */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function styleBlock(src: string, key: string): string {
  const m = new RegExp(`\\n\\s*${key}: \\{([^}]*)\\}`).exec(src);
  if (!m) throw new Error(`no style ${key}`);
  return m[1];
}

const photo = (hash: string | null = null): Prepared => ({
  full: new ArrayBuffer(1000),
  thumb: new ArrayBuffer(100),
  hash,
});

function fakeClient(opts: { commentsOff?: "error" | "throw" } = {}) {
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const order: string[] = [];
  const inserted: Record<string, unknown>[] = [];
  const uploads: string[] = [];
  const bucket: PhotoBucket = {
    async upload(path) {
      uploads.push(path);
      order.push("upload");
      return { error: null };
    },
    getPublicUrl: (path) => ({ data: { publicUrl: `https://cdn/${path}` } }),
  };
  const client: PublishClient = {
    storage: { from: () => bucket },
    async rpc(fn, args) {
      rpcs.push({ fn, args });
      order.push(fn);
      if (fn === "set_comments_off" && opts.commentsOff === "throw") throw new Error("down");
      if (fn === "set_comments_off" && opts.commentsOff === "error") return { data: null, error: { message: "no" } };
      return { data: fn === "check_media" ? false : null, error: null };
    },
    from: () => ({
      insert(row) {
        inserted.push(row as unknown as Record<string, unknown>);
        order.push("insert");
        return { select: () => ({ single: async () => ({ data: { id: "post-1" }, error: null }) }) };
      },
    }),
  };
  return { client, rpcs, order, inserted, uploads };
}

let t = 0;
const now = () => t++;

describe("a post can be words alone, as on the web", () => {
  it("a caption with no photo is a post: nothing uploads, media is null", async () => {
    const f = fakeClient();
    const out = await publishPost(f.client, { userId: "me", caption: "hello", photos: [], now });
    expect(out).toEqual({ ok: true, id: "post-1" });
    expect(f.uploads).toEqual([]);
    expect(f.inserted[0]).toMatchObject({ caption: "hello", body: null, media: null, image_urls: [], image_url: null });
  });

  it("a body alone is a post too", async () => {
    const f = fakeClient();
    expect(await publishPost(f.client, { userId: "me", caption: " ", body: "more", photos: [], now })).toEqual({ ok: true, id: "post-1" });
    expect(f.inserted[0]).toMatchObject({ caption: null, body: "more" });
  });

  it("nothing at all is not a post, and says what to do", async () => {
    const f = fakeClient();
    expect(await publishPost(f.client, { userId: "me", caption: "  ", body: "\n", photos: [], now })).toEqual({ error: EMPTY_MESSAGE });
    expect(f.inserted).toEqual([]);
    expect(f.rpcs).toEqual([]);
  });
});

describe("what the web's composer writes, the phone writes", () => {
  it("the body is kept, trimmed, and its tags are indexed with the caption's", async () => {
    const f = fakeClient();
    await publishPost(f.client, { userId: "me", caption: "#art with @maya", body: "  and #music  ", photos: [], now });
    expect(f.inserted[0]).toMatchObject({
      caption: "#art with @maya",
      body: "and #music",
      hashtags: ["art", "music"],
      mentions: ["maya"],
    });
  });

  it("each photo carries its own description; blank is null", async () => {
    const f = fakeClient();
    await publishPost(f.client, {
      userId: "me",
      caption: "",
      photos: [photo(), photo(), photo()],
      alts: ["  a dog  ", "   ", null],
      now,
    });
    const media = f.inserted[0].media as { alt: string | null }[];
    expect(media.map((m) => m.alt)).toEqual(["a dog", null, null]);
  });

  it("a poll goes in as given", async () => {
    const f = fakeClient();
    await publishPost(f.client, { userId: "me", caption: "which?", photos: [], poll: { options: ["a", "b"] }, now });
    expect(f.inserted[0].poll).toEqual({ options: ["a", "b"] });
    const g = fakeClient();
    await publishPost(g.client, { userId: "me", caption: "x", photos: [], now });
    expect(g.inserted[0].poll).toBeNull();
  });

  it("the frame's shape is kept with photos, and dropped without", async () => {
    const f = fakeClient();
    await publishPost(f.client, { userId: "me", caption: "", photos: [photo()], aspectRatio: 0.75, now });
    expect(f.inserted[0].aspect_ratio).toBe(0.75);
    const g = fakeClient();
    await publishPost(g.client, { userId: "me", caption: "words", photos: [], aspectRatio: 0.75, now });
    expect(g.inserted[0].aspect_ratio).toBeNull();
  });
});

describe("comments closed from the moment it exists", () => {
  it("through set_comments_off after the insert, never in it", async () => {
    const f = fakeClient();
    const out = await publishPost(f.client, { userId: "me", caption: "x", photos: [], commentsOff: true, now });
    expect(out).toEqual({ ok: true, id: "post-1" });
    expect(f.rpcs.find((r) => r.fn === "set_comments_off")?.args).toEqual({ p_kind: "post", p_id: "post-1", p_off: true });
    expect(f.order.indexOf("set_comments_off")).toBeGreaterThan(f.order.indexOf("insert"));
    expect(f.inserted[0]).not.toHaveProperty("comments_off");
  });

  it("not asked, not called", async () => {
    const f = fakeClient();
    await publishPost(f.client, { userId: "me", caption: "x", photos: [], now });
    expect(f.rpcs.some((r) => r.fn === "set_comments_off")).toBe(false);
  });

  it("a refusal is reported with the post, which is live by then", async () => {
    for (const mode of ["error", "throw"] as const) {
      const f = fakeClient({ commentsOff: mode });
      const out = await publishPost(f.client, { userId: "me", caption: "x", photos: [], commentsOff: true, now });
      expect(out).toEqual({ ok: true, id: "post-1", notice: COMMENTS_STILL_ON });
    }
  });
});

describe("the composer's own small decisions", () => {
  it("a fixed shape keeps the largest centred rectangle of that proportion", () => {
    expect(centreCrop(4000, 3000, 1)).toEqual({ originX: 500, originY: 0, width: 3000, height: 3000 });
    expect(centreCrop(3000, 4000, 1)).toEqual({ originX: 0, originY: 500, width: 3000, height: 3000 });
    expect(centreCrop(1000, 1000, 16 / 9)).toEqual({ originX: 0, originY: 218, width: 1000, height: 563 });
    expect(centreCrop(1200, 900, 4 / 3)).toEqual({ originX: 0, originY: 0, width: 1200, height: 900 });
    expect(centreCrop(0, 900, 1)).toEqual({ originX: 0, originY: 0, width: 0, height: 900 });
  });

  it("Auto leaves a photo as picked; a fixed shape cuts its centred rectangle", async () => {
    const cuts: unknown[] = [];
    const crop = async (p: { uri: string }, rect: unknown) => {
      cuts.push(rect);
      return { uri: `${p.uri}-cut`, width: 1, height: 1 };
    };
    const pic = { uri: "a", width: 4000, height: 3000 };
    expect(await fitPhoto(pic, null, crop)).toBe(pic);
    expect(cuts).toEqual([]);
    expect(await fitPhoto(pic, 1, crop)).toEqual({ uri: "a-cut", width: 1, height: 1 });
    expect(cuts).toEqual([{ originX: 500, originY: 0, width: 3000, height: 3000 }]);
  });

  it("Auto is the first photo's shape, clamped as posts.aspect_ratio allows; square before any", () => {
    expect(postAspect(0, { uri: "a", width: 300, height: 400 })).toBe(0.75);
    expect(postAspect(0, { uri: "a", width: 5000, height: 100 })).toBe(MAX_AR);
    expect(postAspect(0, { uri: "a", width: 100, height: 5000 })).toBe(MIN_AR);
    expect(postAspect(0, undefined)).toBe(1);
    expect(postAspect(4, { uri: "a", width: 300, height: 400 })).toBe(16 / 9);
  });

  it("Post is pressable with a photo, a caption or a body", () => {
    expect(canPost(0, "", "")).toBe(false);
    expect(canPost(0, "  ", "\n")).toBe(false);
    expect(canPost(1, "", "")).toBe(true);
    expect(canPost(0, "a", "")).toBe(true);
    expect(canPost(0, "", "b")).toBe(true);
  });

  it("the frame is the column's width, but never taller than 56% of the screen", () => {
    expect(heroSize(360, 800, 1)).toEqual({ width: 360, height: 360 });
    const tall = heroSize(360, 800, 0.4);
    expect(tall.width).toBeCloseTo(179.2);
    expect(tall.height).toBeCloseTo(448);
  });

  it("the preview card's line and the leave sheet's words", () => {
    expect(previewLine("Ana", 0)).toBe("Ana · now");
    expect(previewLine("Ana", 1)).toBe("Ana · now · 1 picture");
    expect(previewLine("Ana", 3)).toBe("Ana · now · 3 pictures");
    expect(leaveCopy(0)).toBe("What you wrote is not kept.");
    expect(leaveCopy(1)).toBe("What you wrote is not kept, and neither is your photo.");
    expect(leaveCopy(4)).toBe("What you wrote is not kept, and neither are your 4 photos.");
  });

  it("the two pages are the web's", () => {
    expect(STEPS.map((s) => s.label)).toEqual(["New Post", "Details"]);
    expect(code(WEB)).toMatch(/const STEPS = \[\{ label: "New Post" \}, \{ label: "Details" \}\] as const;/);
  });
});

describe("moved into core, so both composers use one", () => {
  it("the five shapes, in the web's order", () => {
    expect(POST_SHAPES.map((s) => [s.label, s.value])).toEqual([
      ["Auto", null],
      ["1:1", 1],
      ["3:4", 3 / 4],
      ["4:3", 4 / 3],
      ["16:9", 16 / 9],
    ]);
  });

  it("each shape drawn in its proportion inside 24px", () => {
    expect(shapeBox(null)).toEqual({ width: 24, height: 24 });
    expect(shapeBox(16 / 9)).toEqual({ width: 24, height: 14 });
    expect(shapeBox(3 / 4)).toEqual({ width: 18, height: 24 });
    expect(shapeBox(10)).toEqual({ width: 24, height: 6 });
  });

  it("a poll ships only with two real options, four at most", () => {
    expect(cleanPoll(null)).toBeNull();
    expect(cleanPoll(["a", " "])).toBeNull();
    expect(cleanPoll([" a ", "", "b"])).toEqual({ options: ["a", "b"] });
    expect(cleanPoll(["a", "b", "c", "d", "e"])).toEqual({ options: ["a", "b", "c", "d"] });
  });

  it("topics: trending, then your tags, then your interests, then starters; eight, distinct", () => {
    const merged = mergeTopics({
      trending: [{ tag: "#Art!" }, { tag: "music" }],
      myPosts: [{ hashtags: ["art", "Travel"] }, { hashtags: null }],
      profile: { interests: ["Gaming"], profile_tags: ["k-pop"] },
    });
    expect(merged.slice(0, 5)).toEqual(["art", "music", "travel", "gaming", "kpop"]);
    expect(merged).toHaveLength(8);
    expect(new Set(merged).size).toBe(8);
    expect(mergeTopics({ trending: null, myPosts: null, profile: null })).toEqual(STARTERS.slice(0, 8));
  });

  it("a topic the caption already carries is not offered", () => {
    expect(availableTopics(["art", "music"], "love #Art")).toEqual(["music"]);
  });

  it("and the web uses them rather than its own copies", () => {
    const web = code(WEB);
    expect(web).toMatch(/const RATIOS = POST_SHAPES\.map\(/);
    expect(web).toMatch(/const cleanPoll = cleanPollOf\(pollOptions\);/);
    expect(web).toMatch(/style=\{shapeBox\(r\.value\)\}/);
    expect(web).not.toMatch(/const clampAR =|function shapeBox/);
    const topics = code(WEB_TOPICS);
    expect(topics).toMatch(/setTopics\(mergeTopics\(\{ trending, myPosts, profile: prof \}\)\)/);
    expect(topics).toMatch(/const available = availableTopics\(topics, caption\);/);
  });
});

describe("the topic chips read what the web's read", () => {
  it("interests, trending six, and the author's last twenty posts", async () => {
    const calls: string[] = [];
    const client: TopicsClient = {
      from(table) {
        return {
          select(cols) {
            return {
              eq(col, val) {
                calls.push(`${table}.${cols}.${col}=${val}`);
                return {
                  maybeSingle: async () => ({ data: { interests: ["Art"], profile_tags: [] } }),
                  order(c, o) {
                    calls.push(`order ${c} ${o.ascending}`);
                    return {
                      limit: async (n: number) => {
                        calls.push(`limit ${n}`);
                        return { data: [{ hashtags: ["mine"] }] };
                      },
                    };
                  },
                };
              },
            };
          },
        };
      },
      rpc: async (fn, args) => {
        calls.push(`${fn} ${args.p_limit}`);
        return { data: [{ tag: "hot" }] };
      },
    };
    const out = await loadTopics(client, "me");
    expect(out.slice(0, 3)).toEqual(["hot", "mine", "art"]);
    expect(calls).toEqual(
      expect.arrayContaining([
        "profiles.interests, profile_tags.id=me",
        "get_trending_tags 6",
        "posts.hashtags.user_id=me",
        "order created_at false",
        "limit 20",
      ]),
    );
  });
});

describe("the screen, as the web's PostComposer draws it", () => {
  const src = code(SCREEN);

  it("Post sends everything the composer holds", () => {
    const post = src.slice(src.indexOf("const post = useCallback"), src.indexOf("const onHeroScroll"));
    expect(post).toMatch(/caption,\s*body,\s*photos: prepared,/);
    expect(post).toMatch(/alts: pics\.map\(\(p\) => p\.alt\)/);
    expect(post).toMatch(/poll: cleanPoll\(pollOptions\)/);
    expect(post).toMatch(/aspectRatio: pics\.length \? aspect : null/);
    expect(post).toMatch(/commentsOff: closeComments/);
    expect(post).toMatch(/if \(result\.notice\) Alert\.alert\(result\.notice\)/);
  });

  it("a shape re-frames every photo from its original, so the choice is reversible", () => {
    const change = src.slice(src.indexOf("const changeShape = useCallback"), src.indexOf("const removePic"));
    expect(change).toMatch(/for \(const p of pics\) next\.push\(\{ \.\.\.p, shown: await fit\(p\.orig, idx\) \}\)/);
    const fit = src.slice(src.indexOf("const fit = useCallback"), src.indexOf("const pick = useCallback"));
    expect(fit).toMatch(/fitPhoto\(p, POST_SHAPES\[idx\]\.value, cropWithManipulator\)/);
  });

  it("the header is the web's PageHeader, titled by the page", () => {
    expect(src).toMatch(/\{STEPS\[step\]\.label\}/);
    expect(styleBlock(src, "title")).toMatch(/fontFamily: family\.extrabold, fontSize: 17, letterSpacing: -0\.425/);
  });

  it("step bars: 3px, lime for this page, faded lime behind, border ahead", () => {
    expect(styleBlock(src, "bar")).toMatch(/height: 3/);
    expect(styleBlock(src, "barOn")).toMatch(/palette\.accent/);
    expect(styleBlock(src, "barDone")).toMatch(/rgba\(163, 230, 53, 0\.4\)/);
    expect(src).toMatch(/i === step \? styles\.barOn : i < step \? styles\.barDone : null/);
  });

  it("the pick card, the picture overlays and the strip", () => {
    expect(styleBlock(src, "pickCard")).toMatch(/borderRadius: 16,\s*borderWidth: 2,\s*borderStyle: "dashed"/);
    expect(src).toMatch(/Tap to add photos/);
    expect(src).toMatch(/Only words\? Tap Next\./);
    expect(styleBlock(src, "overlayRound")).toMatch(/width: 32,\s*height: 32/);
    expect(styleBlock(src, "altOn")).toMatch(/palette\.accent/);
    expect(styleBlock(src, "thumb")).toMatch(/width: 56, height: 56, borderRadius: 12/);
  });

  it("Details: labelled caption, counters, topics, Add more, parsed tags, poll and comments", () => {
    for (const words of [
      "Caption",
      "Shows next to your name",
      "Write a caption…",
      "ADD A TOPIC",
      "+ Add more",
      "Say more",
      "Optional · appears below the caption",
      "Use # to add hashtags · @ to mention someone",
      "Ask something",
      "Your caption is the question. 2–4 options.",
      "+ Add option",
      "Your caption shows here",
    ]) {
      expect(src, words).toContain(words);
    }
    expect(src).toMatch(/accessibilityRole="switch"\s*accessibilityLabel="Comments"/);
    expect(styleBlock(src, "track")).toMatch(/width: 44, height: 24/);
  });

  it("Next and Post are the web's 48px lime buttons; Post greys out with nothing to post", () => {
    expect(styleBlock(src, "next")).toMatch(/height: 48, borderRadius: 12, backgroundColor: palette\.accent/);
    expect(styleBlock(src, "postButton")).toMatch(/flex: 1, height: 48, borderRadius: 12/);
    expect(src).toMatch(/disabled=\{!canPost \|\| submitted\}/);
    expect(src).toMatch(/\{submitted \? "Sharing…" : "Post"\}/);
  });

  it("what is not ported is written in the file", () => {
    const raw = readFileSync(SCREEN, "utf8");
    for (const absent of ["cropper is not ported", "reorder by dragging", "No Music or Schedule rows", "No draft kept"]) {
      expect(raw, absent).toContain(absent);
    }
  });
});
