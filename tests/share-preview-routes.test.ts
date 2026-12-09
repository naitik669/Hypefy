// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The link preview routes (9 Dec 2026). Each must read with the signed-out
 * client: the picture is cached and served to everyone who gets the link, so
 * drawing it with whoever asked first's session would put a private
 * account's post in front of strangers. The session client is rigged to
 * throw, so a route that reached for it fails here.
 */

const ID = "3f2b8c1e-9d4a-4e6b-8a7c-1b2c3d4e5f60";

// ── The routes: driven, with the session client rigged to fail ─────────
const seen = vi.hoisted(() => ({ clients: [] as unknown[], cards: [] as unknown[] }));
const ANON = { anon: true };
vi.mock("@/lib/supabase/anon", () => ({ createAnonClient: () => ANON, PREVIEW_TTL: 3600 }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    throw new Error("a preview read with the caller's session");
  },
}));
vi.mock("@/lib/share/share-card", async (orig) => {
  const real = await orig<typeof import("@/lib/share/share-card")>();
  const spy =
    (name: string) =>
    async (db: unknown, ...rest: unknown[]) => {
      seen.clients.push(db);
      return {
        kind: name === "board" ? "board" : "photo",
        title: "Goa trip",
        author: { name: "Meera K", username: "meera.k" },
        name,
        rest,
      };
    };
  return {
    ...real,
    loadPostCard: spy("post"),
    loadShotCard: spy("shot"),
    loadShowCard: spy("show"),
    loadBoardCard: spy("board"),
  };
});
vi.mock("@/lib/share/share-image", () => ({
  SHARE_SIZE: { width: 1200, height: 630 },
  shareImage: async (card: unknown) => (seen.cards.push(card), "PNG"),
}));

describe("each preview picture is read signed out and cached", () => {
  beforeEach(() => {
    seen.clients.length = 0;
    seen.cards.length = 0;
  });

  const routes = [
    ["post", () => import("@/app/(app)/p/[postId]/opengraph-image"), { postId: ID }],
    ["shot", () => import("@/app/(app)/shots/[shotId]/opengraph-image"), { shotId: ID }],
    ["show", () => import("@/app/(app)/shows/[showId]/opengraph-image"), { showId: ID }],
    ["board", () => import("@/app/(app)/showcase/[showcaseId]/opengraph-image"), { showcaseId: ID }],
  ] as const;

  for (const [name, load, params] of routes) {
    it(`${name}: loads with the anon client, draws what it loaded, and keeps it an hour`, async () => {
      const mod = await load();
      expect(await mod.default({ params: Promise.resolve(params) } as never)).toBe("PNG");
      expect(seen.clients).toEqual([ANON]);
      expect(seen.cards).toEqual([
        expect.objectContaining({ name, rest: name === "show" ? [ID, expect.any(Number)] : [ID] }),
      ]);
      expect((mod as { revalidate: number }).revalidate).toBe(3600);
      expect(mod.size).toEqual({ width: 1200, height: 630 });
    });
  }

  it("the Show and Showcase page titles are read signed out too", async () => {
    const show = await import("@/app/(app)/shows/[showId]/page");
    const board = await import("@/app/(app)/showcase/[showcaseId]/page");
    const s = await show.generateMetadata({ params: Promise.resolve({ showId: ID }) });
    const b = await board.generateMetadata({ params: Promise.resolve({ showcaseId: ID }) });
    expect(seen.clients).toEqual([ANON, ANON]);
    expect(s.title).toBe("Meera K's Show on Hypefy");
    expect(b.title).toBe("Goa trip · @meera.k on Hypefy");
  });
});
