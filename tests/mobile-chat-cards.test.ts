import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  cardOf,
  cardRoute,
  pageBurn,
  pageEnded,
  pagePaint,
  pageReplyLine,
  postPicture,
  SHARED_POST_COLUMNS,
  SHARED_SHOT_COLUMNS,
  stopOf,
  withCard,
  type CardMessage,
  type CardReader,
  type SharedPostRow,
  type SharedShotRow,
} from "../apps/mobile/src/messages/cards";
import { MESSAGE_COLUMNS } from "../apps/mobile/src/messages/load";
import { DIARY_COLORS } from "@hypefy/core/diary-colors";
import { diaryTheme } from "@/components/diary/DiaryPage";

/**
 * A post, a Shot and a page reply in a phone thread: the web's
 * SharedPostCard, SharedShotCard and PageReplyEmbed. Before this the phone
 * wrote "Sent a post — open it on the web" for every one of them (52 posts,
 * 10 Shots, 72 page replies on live, 21 Dec). The rules are driven; the
 * drawing and the thread's wiring are read.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

const author = { username: "mira", display_name: "Mira K", avatar_hue: 30, avatar_url: null };
const post: SharedPostRow = {
  id: "p1",
  caption: "hello",
  image_url: "https://x/a.jpg",
  image_urls: ["https://x/a.jpg", "https://x/b.jpg", "https://x/c.jpg"],
  aspect_ratio: 1,
  profiles: [author],
};
const shot: SharedShotRow = { id: "s1", media_url: "https://x/s.mp4", poster_url: null, caption: null, profiles: author };
const base = { body: null, metadata: null, is_unsent: false, removed_at: null };

describe("which card a message is", () => {
  it("a shared post with its post read is a post card, author unwrapped from the join's array", () => {
    const c = cardOf({ ...base, kind: "post", post_id: "p1", post });
    expect(c?.as).toBe("post");
    if (c?.as !== "post") return;
    expect(c.author).toEqual(author);
    expect(c.slide).toBe(0);
    expect(c.showCaption).toBe(true);
  });

  it("takes the shared photo from the message, clamped to the photos there are", () => {
    const at = (slide: unknown) => {
      const c = cardOf({ ...base, kind: "post", post, metadata: { slide } });
      return c?.as === "post" ? c.slide : null;
    };
    expect(at(2)).toBe(2);
    expect(at(9)).toBe(2);
    expect(at(-1)).toBe(0);
    expect(at("2")).toBe(0);
  });

  it("hides the caption when a forwarded comment hangs off the card (the web's showCaption)", () => {
    const c = cardOf({ ...base, kind: "post", post, metadata: { comment_id: "c1" } });
    expect(c?.as === "post" && c.showCaption).toBe(false);
  });

  it("a post or Shot that was not read (deleted, or hidden from you) stays a bubble", () => {
    expect(cardOf({ ...base, kind: "post", post_id: "p1", post: null })).toBeNull();
    expect(cardOf({ ...base, kind: "shot", shot_id: "s1", shot: null })).toBeNull();
  });

  it("an unsent or removed message is never a card", () => {
    expect(cardOf({ ...base, kind: "post", post, is_unsent: true })).toBeNull();
    expect(cardOf({ ...base, kind: "shot", shot, removed_at: "2026-12-01" })).toBeNull();
  });

  it("a shared Shot is a Shot card, its author read from an object join too", () => {
    const c = cardOf({ ...base, kind: "shot", shot });
    expect(c?.as).toBe("shot");
    expect(c?.as === "shot" && c.author).toEqual(author);
  });

  it("a page reply is a page card only when its snapshot reads", () => {
    const page = { text: "late night", color: null, hue: 120, written_at: null, image_url: null, track: null };
    const c = cardOf({ ...base, kind: "page_reply", body: "🔥", metadata: { page } });
    expect(c?.as).toBe("page");
    expect(c?.as === "page" && c.body).toBe("🔥");
    expect(c?.as === "page" && c.page.hue).toBe(120);
    expect(cardOf({ ...base, kind: "page_reply", body: "hi", metadata: { page: { text: 4 } } })).toBeNull();
    expect(cardOf({ ...base, kind: "page_reply", body: "hi", metadata: null })).toBeNull();
  });

  it("a text message is not a card", () => {
    expect(cardOf({ ...base, kind: "text", body: "hey" })).toBeNull();
  });
});

describe("what the post card shows", () => {
  it("the shared photo, else the first, else the old single image, and the count", () => {
    expect(postPicture(post, 1)).toEqual({ image: "https://x/b.jpg", count: 3 });
    expect(postPicture({ ...post, image_urls: null }, 0)).toEqual({ image: "https://x/a.jpg", count: 1 });
    expect(postPicture({ ...post, image_urls: null, image_url: null }, 0)).toEqual({ image: null, count: 0 });
  });

  it("opens the post or the Shot", () => {
    const p = cardOf({ ...base, kind: "post", post, metadata: { slide: 2 } });
    const s = cardOf({ ...base, kind: "shot", shot });
    if (p?.as !== "post" || s?.as !== "shot") throw new Error("not cards");
    expect(cardRoute(p)).toEqual({ pathname: "/post/[id]", params: { id: "p1" } });
    expect(cardRoute(s)).toEqual({ pathname: "/shots", params: { start: "s1" } });
  });
});

describe("a page reply's words", () => {
  it("says who did what, from where you sit, with the owner's first name", () => {
    expect(pageReplyLine("nice", true, "Mira K")).toBe("You replied to Mira's page");
    expect(pageReplyLine("🔥", true, "Mira K")).toBe("You reacted to Mira's page");
    expect(pageReplyLine("nice", false, null)).toBe("Replied to your page");
    expect(pageReplyLine("🔥", false, null)).toBe("Reacted to your page");
  });

  it("a page has ended after 24 hours, not before", () => {
    const at = "2026-12-20T00:00:00.000Z";
    const t = new Date(at).getTime();
    expect(pageEnded(at, t + 24 * 3_600_000)).toBe(false);
    expect(pageEnded(at, t + 24 * 3_600_000 + 1)).toBe(true);
    expect(pageEnded(null, t + 99 * 3_600_000)).toBe(false);
  });
});

describe("a page's colours are the web's", () => {
  const keys: (string | null)[] = [null, "nope", ...DIARY_COLORS.map((c) => c.key)];

  it("the burn line matches diaryTheme's for every colour", () => {
    for (const key of keys) {
      const web = diaryTheme(key, 210).burn;
      const phone = pageBurn(key, 210);
      const asCss = phone.length === 2 ? `linear-gradient(90deg, ${phone[0]}, ${phone[1]})` : phone[0];
      expect(asCss, `colour ${key}`).toBe(web);
    }
  });

  it("the glow's reach and stop and the linear's angle match diaryTheme's background", () => {
    for (const key of keys) {
      const web = diaryTheme(key, 210).background;
      const p = pagePaint(key, 210);
      expect(web, `colour ${key}`).toContain(`radial-gradient(${p.glowRx * 100}% ${Math.round(p.glowRy * 100)}% at 0% 0%`);
      expect(web, `colour ${key}`).toContain(`transparent ${Math.round(p.glowStop * 100)}%`);
      expect(web, `colour ${key}`).toContain(`linear-gradient(${p.angle}deg`);
    }
  });

  it("splits an alpha out of a colour for an SVG stop", () => {
    expect(stopOf("hsl(84 81% 55% / 0.32)")).toEqual({ color: "#9fe92f", opacity: 0.32 });
    expect(stopOf("hsl(0 0% 100%)")).toEqual({ color: "#ffffff", opacity: 1 });
  });
});

describe("a card for a message that arrived live", () => {
  function fake(result: { data: unknown; error: unknown }) {
    const calls: string[] = [];
    const client: CardReader = {
      from: (table) => ({
        select: (columns) => ({
          eq: (column, value) => {
            calls.push(`${table}|${columns}|${column}=${value}`);
            return { maybeSingle: async () => result };
          },
        }),
      }),
    };
    return { client, calls };
  }

  it("reads the post with the thread's own columns and joins it in", async () => {
    const { client, calls } = fake({ data: post, error: null });
    const got = await withCard(client, { ...base, kind: "post", post_id: "p1" } as CardMessage);
    expect(calls).toEqual([`posts|${SHARED_POST_COLUMNS}|id=p1`]);
    expect(got.post).toBe(post);
  });

  it("reads the Shot from shots", async () => {
    const { client, calls } = fake({ data: shot, error: null });
    const got = await withCard(client, { ...base, kind: "shot", shot_id: "s1" } as CardMessage);
    expect(calls).toEqual([`shots|${SHARED_SHOT_COLUMNS}|id=s1`]);
    expect(got.shot).toBe(shot);
  });

  it("a refused read leaves the message as it was", async () => {
    const m = { ...base, kind: "post", post_id: "p1" };
    // Data alongside the error, so the error is what decides.
    const { client } = fake({ data: post, error: { message: "denied" } });
    expect(await withCard(client, m)).toBe(m);
    const s = { ...base, kind: "shot", shot_id: "s1" };
    expect(await withCard(fake({ data: shot, error: { message: "denied" } }).client, s)).toBe(s);
  });

  it("reads nothing for a message that already has its card, or is not a share", async () => {
    const { client, calls } = fake({ data: post, error: null });
    await withCard(client, { ...base, kind: "post", post_id: "p1", post });
    await withCard(client, { ...base, kind: "text" });
    expect(calls).toEqual([]);
  });
});

describe("the thread draws them", () => {
  const thread = code("apps/mobile/app/messages/[id].tsx");
  const bubble = thread.slice(thread.indexOf("function Bubble("), thread.indexOf("function EmptyThread") > 0 ? thread.indexOf("function EmptyThread") : undefined);

  it("asks for the post and Shot with the card's columns", () => {
    expect(MESSAGE_COLUMNS).toContain(`post:posts(${SHARED_POST_COLUMNS})`);
    expect(MESSAGE_COLUMNS).toContain(`shot:shots(${SHARED_SHOT_COLUMNS})`);
    expect(MESSAGE_COLUMNS).toMatch(/(^|[ ,])post_id,/);
    expect(MESSAGE_COLUMNS).toMatch(/(^|[ ,])shot_id,/);
  });

  it("the bubble returns each card before it would write the web fallback", () => {
    const card = bubble.indexOf("const card = cardOf(message)");
    expect(card).toBeGreaterThan(-1);
    const fallback = bubble.indexOf("open it on the web");
    for (const tag of ["<SharedPostCard", "<SharedShotCard", "<PageReplyCard"]) {
      const at = bubble.indexOf(tag);
      expect(at, tag).toBeGreaterThan(card);
      expect(at, tag).toBeLessThan(fallback);
    }
    expect(bubble).toMatch(/card\?\.as === "post"\) \{\s*return \(\s*<SharedPostCard/);
    expect(bubble).toMatch(/card\?\.as === "shot"\) \{\s*return <SharedShotCard/);
    expect(bubble).toMatch(/card\?\.as === "page"\) \{\s*return <PageReplyCard/);
  });

  it("a card opens where cardRoute says, and its dots open the message's menu", () => {
    expect(bubble.match(/onOpen=\{\(\) => router\.push\(cardRoute\(card\)\)\}/g)?.length).toBe(2);
    expect(bubble.match(/onMore=\{onHold\}/g)?.length).toBe(2);
  });

  it("a live insert of a share reads its card", () => {
    const insert = thread.slice(thread.indexOf('event: "INSERT"'), thread.indexOf('event: "UPDATE"'));
    expect(insert).toMatch(/withCard\(supabase as never, next\)\.then/);
  });

  it("a page reply you sent names their page; theirs names yours", () => {
    expect(thread).toMatch(/pageOwner=\{\s*mine\s*\?\s*\{ name: header\?\.title/);
    expect(bubble).toMatch(/owner=\{pageOwner\}/);
  });
});
