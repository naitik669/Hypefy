import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { isOpenPath } from "@/lib/invite-gate";

/*
 * A Showcase opened by a signed-out stranger (3 Dec 2026: tapping a board on
 * a public profile answered "Invite only", and an empty board 404'd from the
 * profile's own row). The gate now lets a board's own address through; the
 * page must still 404 a board the database will not show the visitor, BEFORE
 * deciding the board is merely empty. Who the database shows is proven
 * separately against the real policies in supabase/checks/showcase_public.
 */

const ID = "3f2b8c1e-9d4a-4e6b-8a7c-1b2c3d4e5f60";

describe("the invite gate and a Showcase", () => {
  it("lets a signed-out visitor open a board and its grid", () => {
    expect(isOpenPath(`/showcase/${ID}`)).toBe(true);
    expect(isOpenPath(`/showcase/${ID}/grid`)).toBe(true);
    expect(isOpenPath(`/showcase/${ID.toUpperCase()}/`)).toBe(true);
  });

  it("keeps making a board, and anything else under /showcase, behind the gate", () => {
    for (const p of [
      "/showcase",
      "/showcase/",
      "/showcase/new",
      `/showcase/${ID}/edit`,
      `/showcase/${ID}/grid/x`,
      `/showcase/${ID}x`,
      "/showcasefoo",
      `/x/showcase/${ID}`,
    ]) {
      expect([p, isOpenPath(p)]).toEqual([p, false]);
    }
  });
});

// ── The player page, driven with a fake session client ──────────────────
const nav = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT ${to}`);
  }),
}));
vi.mock("next/navigation", () => nav);

const db = vi.hoisted(() => ({ tables: {} as Record<string, unknown> }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: null } }) },
    from: (table: string) => {
      const result = { data: db.tables[table] ?? null, error: null };
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order"]) chain[m] = () => chain;
      chain.maybeSingle = async () => result;
      chain.then = (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) =>
        Promise.resolve(result).then(ok, no);
      return chain;
    },
  }),
}));

async function open() {
  const { default: ShowcasePage } = await import("@/app/(app)/showcase/[showcaseId]/page");
  return ShowcasePage({
    params: Promise.resolve({ showcaseId: ID }),
    searchParams: Promise.resolve({}),
  });
}

describe("the Showcase player page", () => {
  beforeEach(() => {
    db.tables = {};
    nav.notFound.mockClear();
    nav.redirect.mockClear();
  });

  it("404s a board the visitor may not see, and never says it is merely empty", async () => {
    // A private account's board: RLS returns no board AND no items.
    db.tables = { showcases: null, showcase_items: [] };
    await expect(open()).rejects.toThrow("NOT_FOUND");
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it("opens an empty board as its grid instead of a 404", async () => {
    db.tables = {
      showcases: { id: ID, user_id: "u1", title: "Kept" },
      showcase_items: [],
      profiles: { username: "naitik" },
    };
    await expect(open()).rejects.toThrow(`REDIRECT /showcase/${ID}/grid`);
    expect(nav.notFound).not.toHaveBeenCalled();
  });

  it("plays a board that has something in it", async () => {
    db.tables = {
      showcases: { id: ID, user_id: "u1", title: "Kept" },
      showcase_items: [
        {
          id: "i1",
          kind: "upload",
          media_url: "https://x/a.jpg",
          poster_url: null,
          caption: null,
          position: 0,
          created_at: "2026-12-03T00:00:00Z",
          shows: null,
          shots: null,
        },
      ],
      profiles: { username: "naitik" },
    };
    await expect(open()).resolves.toBeTruthy();
    expect(nav.notFound).not.toHaveBeenCalled();
    expect(nav.redirect).not.toHaveBeenCalled();
  });
});

describe("both Showcase pages read as the visitor", () => {
  /*
   * The gate opening is only safe because RLS hides a private account's
   * boards. A page that read with the service key would show them to anyone.
   */
  const strip = (s: string) =>
    s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  for (const f of [
    "src/app/(app)/showcase/[showcaseId]/page.tsx",
    "src/app/(app)/showcase/[showcaseId]/grid/page.tsx",
  ]) {
    it(f, () => {
      const src = strip(readFileSync(f, "utf8"));
      expect(src).toMatch(/import \{ createClient \} from "@\/lib\/supabase\/server";/);
      expect(src).not.toMatch(/supabase\/admin|service_role|SERVICE_ROLE|createAdminClient/);
    });
  }
});
