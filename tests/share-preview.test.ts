// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { isOpenPath } from "@/lib/invite-gate";
import {
  boardCard,
  hypes,
  loadBoardCard,
  loadPostCard,
  loadShotCard,
  loadShowCard,
  postCard,
  showCard,
  timeLeft,
  type BoardRow,
  type PostRow,
} from "@/lib/share/share-card";

/*
 * Link previews for posts, Shots, Shows and Showcases (9 Dec 2026, design A
 * "Photo first"). What is guaranteed here:
 *   - the gate lets a chat app reach a Show and every preview picture;
 *   - every preview is read with the signed-out client, never the caller's
 *     session, because the picture is cached and served to everyone;
 *   - what each kind of content draws, and that nothing hidden draws.
 * Who anon can read is RLS. Measured on live 9 Dec 2026 in a rolled-back
 * transaction: anon read 1 post, 1 Shot, 1 board while their owners were
 * public, 0 of each once set private. The routes: share-preview-routes.test.ts.
 */

const ID = "3f2b8c1e-9d4a-4e6b-8a7c-1b2c3d4e5f60";
const author = { display_name: "Meera K", username: "meera.k", avatar_url: null, avatar_hue: 300 };

describe("the invite gate and link previews", () => {
  it("lets a signed-out chat app open a Show and fetch every preview picture", () => {
    for (const p of [
      `/shows/${ID}`,
      `/shows/${ID}/`,
      `/shows/${ID}/opengraph-image`,
      `/shows/${ID}/opengraph-image-1a2b3c`,
      `/showcase/${ID}/opengraph-image`,
      `/showcase/${ID}/opengraph-image-9z8y7x`,
      `/p/${ID}/opengraph-image`,
      `/shots/${ID}/opengraph-image`,
    ]) {
      expect([p, isOpenPath(p)]).toEqual([p, true]);
    }
  });

  it("keeps making Shows, collabs and the rest of /shows behind the gate", () => {
    for (const p of [
      "/shows",
      "/shows/",
      "/shows/add",
      "/shows/collab",
      `/shows/${ID}/answers`,
      `/shows/${ID}/opengraph-image/x`,
      `/shows/${ID}x`,
      `/showcase/${ID}/edit`,
      `/x/shows/${ID}`,
    ]) {
      expect([p, isOpenPath(p)]).toEqual([p, false]);
    }
  });
});

// ── A fake client that records what each loader asks for ────────────────
type Call = { table: string; select: string; filters: string[] };
function fakeDb(data: unknown) {
  const calls: Call[] = [];
  return {
    calls,
    from(table: string) {
      const call: Call = { table, select: "", filters: [] };
      calls.push(call);
      const chain: Record<string, unknown> = {
        select: (s: string) => ((call.select = s), chain),
        eq: (c: string, v: string) => (call.filters.push(`${c}=${v}`), chain),
        is: (c: string, v: null) => (call.filters.push(`${c} is ${v}`), chain),
        maybeSingle: async () => ({ data, error: null }),
      };
      return chain;
    },
  };
}

describe("loaders", () => {
  it("a post: asks by id, leaves out removed ones, and draws its photo with the author band", async () => {
    const db = fakeDb({
      caption: "golden hour",
      body: null,
      image_url: "https://x.supabase.co/storage/v1/object/public/post-images/a.jpg",
      image_urls: null,
      hype_count: 128,
      poll: null,
      profiles: author,
    });
    const card = await loadPostCard(db, ID);
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0].table).toBe("posts");
    expect(db.calls[0].filters).toEqual([`id=${ID}`, "removed_at is null"]);
    expect(card).toEqual({
      kind: "photo",
      picture: "https://x.supabase.co/storage/v1/object/public/post-images/a.jpg",
      author: { name: "Meera K", username: "meera.k", avatarUrl: null, hue: 300 },
      line: "@meera.k · 128 hypes",
    });
  });

  it("a Shot: leaves out removed ones and draws the cover", async () => {
    const db = fakeDb({ poster_url: "https://x/p.jpg", profiles: [author] });
    const card = await loadShotCard(db, ID);
    expect(db.calls[0].table).toBe("shots");
    expect(db.calls[0].filters).toEqual([`id=${ID}`, "removed_at is null"]);
    expect(card).toMatchObject({ kind: "shot", picture: "https://x/p.jpg" });
  });

  it("a Showcase: leaves out a removed board and its removed items", async () => {
    const db = fakeDb(null);
    expect(await loadBoardCard(db, ID)).toBeNull();
    expect(db.calls[0].table).toBe("showcases");
    expect(db.calls[0].filters).toEqual([`id=${ID}`, "removed_at is null", "showcase_items.removed_at is null"]);
  });

  it("nothing found (private, expired, Close friends, missing) draws nothing", async () => {
    expect(await loadPostCard(fakeDb(null), ID)).toBeNull();
    expect(await loadShotCard(fakeDb(null), ID)).toBeNull();
    expect(await loadShowCard(fakeDb(null), ID, 0)).toBeNull();
  });
});

describe("what each kind draws", () => {
  const post = (p: Partial<PostRow>): PostRow => ({
    caption: null,
    body: null,
    image_url: null,
    image_urls: null,
    hype_count: 0,
    poll: null,
    profiles: author,
    ...p,
  });

  it("a carousel draws its first photo", () => {
    expect(postCard(post({ image_urls: ["https://x/1.jpg", "https://x/2.jpg"] }))).toMatchObject({
      kind: "photo",
      picture: "https://x/1.jpg",
    });
  });

  it("a post with no photo draws its words, then its caption, then a poll's question", () => {
    expect(postCard(post({ body: "chai stall", caption: "c" }))).toMatchObject({ kind: "words", text: "chai stall" });
    expect(postCard(post({ caption: "just a caption" }))).toMatchObject({ kind: "words", text: "just a caption" });
    expect(postCard(post({ poll: { question: "Tea or coffee?" } }))).toMatchObject({ kind: "words", text: "Tea or coffee?" });
    expect(postCard(post({}))).toBeNull();
  });

  it("never hands a video or a non-https address to the drawing", () => {
    expect(postCard(post({ image_url: "https://x/clip.mp4", caption: "c" }))).toMatchObject({ kind: "words" });
    expect(postCard(post({ image_url: "http://x/a.jpg", caption: "c" }))).toMatchObject({ kind: "words" });
  });

  it("an author with no username (half-made account) draws nothing", () => {
    expect(postCard(post({ image_url: "https://x/a.jpg", profiles: { ...author, username: null } }))).toBeNull();
  });

  it("a Show on air says how long is left; a kept Show past its day has no clock", () => {
    const now = Date.parse("2026-12-09T06:00:00Z");
    const row = { media_url: "https://x/s.jpg", poster_url: null, profiles: author };
    expect(showCard({ ...row, expires_at: "2026-12-09T12:30:00Z" }, now)).toMatchObject({
      kind: "photo",
      picture: "https://x/s.jpg",
      line: "Meera K's Show · 6 hours left",
    });
    expect(showCard({ ...row, expires_at: "2026-12-08T12:00:00Z" }, now)).toMatchObject({ line: "Meera K's Show" });
  });

  it("a video Show draws its poster, and with no poster falls back to the play card", () => {
    const row = { media_url: "https://x/s.mp4", expires_at: null, profiles: author };
    expect(showCard({ ...row, poster_url: "https://x/p.jpg" }, 0)).toMatchObject({ kind: "photo", picture: "https://x/p.jpg" });
    expect(showCard({ ...row, poster_url: null }, 0)).toMatchObject({ kind: "shot", picture: null });
  });

  it("a board draws its first four items in board order, whatever kind they are", () => {
    const item = (position: number, extra: Partial<BoardRow["showcase_items"][number]>) => ({
      media_url: null,
      poster_url: null,
      position,
      shows: null,
      shots: null,
      ...extra,
    });
    const card = boardCard({
      title: " Goa trip ",
      cover_url: null,
      profiles: author,
      showcase_items: [
        item(3, { media_url: "https://x/d.jpg" }),
        item(0, { shows: { media_url: "https://x/a.mp4", poster_url: "https://x/a.jpg" } }),
        item(4, { media_url: "https://x/e.jpg" }),
        item(1, { shots: [{ media_url: "https://x/b.mp4", poster_url: "https://x/b.jpg" }] }),
        item(2, { poster_url: "https://x/c.jpg" }),
      ],
    });
    expect(card).toMatchObject({
      kind: "board",
      title: "Goa trip",
      count: 5,
      pictures: ["https://x/a.jpg", "https://x/b.jpg", "https://x/c.jpg", "https://x/d.jpg"],
    });
  });

  it("an empty board draws its cover", () => {
    expect(boardCard({ title: null, cover_url: "https://x/c.jpg", profiles: author, showcase_items: [] })).toMatchObject({
      title: "Showcase",
      pictures: ["https://x/c.jpg"],
      count: 0,
    });
  });

  it("counts and clocks read naturally", () => {
    expect([hypes(0), hypes(1), hypes(999), hypes(1200), hypes(2_500_000)]).toEqual([
      "0 hypes",
      "1 hype",
      "999 hypes",
      "1.2K hypes",
      "2.5M hypes",
    ]);
    const now = 0;
    expect(timeLeft(new Date(30 * 60_000).toISOString(), now)).toBe("Less than an hour left");
    expect(timeLeft(new Date(90 * 60_000).toISOString(), now)).toBe("1 hour left");
    expect(timeLeft(new Date(-1).toISOString(), now)).toBeNull();
    expect(timeLeft(null, now)).toBeNull();
  });
});


// ── The signed-out client itself ────────────────────────────────────────
const made = vi.hoisted(() => ({ args: [] as unknown[][] }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: (...args: unknown[]) => (made.args.push(args), { made: true }),
}));

describe("createAnonClient", () => {
  it("holds no session and caches every read for PREVIEW_TTL", async () => {
    const { createAnonClient, PREVIEW_TTL } = await import("@/lib/supabase/anon");
    createAnonClient();
    const [, key, opts] = made.args[0] as [string, string, { auth: unknown; global: { fetch: typeof fetch } }];
    expect(key).toBe(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
    expect(opts.auth).toEqual({ persistSession: false, autoRefreshToken: false, detectSessionInUrl: false });

    const sent: unknown[][] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (...a: unknown[]) => (sent.push(a), new Response("[]"))) as typeof fetch;
    try {
      await opts.global.fetch("https://db/rest/v1/posts", { headers: { apikey: "k" } });
    } finally {
      globalThis.fetch = real;
    }
    expect(PREVIEW_TTL).toBe(3600);
    expect(sent).toEqual([["https://db/rest/v1/posts", { headers: { apikey: "k" }, next: { revalidate: 3600 } }]]);
  });
});
