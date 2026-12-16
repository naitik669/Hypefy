import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { BOARD_ITEM_COLUMNS, loadBoard, loadBoards, railColumns } from "../apps/mobile/src/showcase/boards";

/**
 * Showcases on the phone (16 Dec 2026): the boards on a profile and one
 * board played through, read as the web reads them. The reads are driven
 * against fakes; the screens are read.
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

type Reply = { data: unknown; error: unknown };

/** A PostgREST-shaped fake: each table answers from a queue, and every step is written down. */
function fake(replies: Record<string, Reply[]>) {
  const steps: string[] = [];
  function chain(table: string) {
    const take = () => Promise.resolve(replies[table]?.shift() ?? { data: null, error: null });
    const c = {
      select: (cols: string) => (steps.push(`${table} select ${cols}`), c),
      eq: (col: string, v: string) => (steps.push(`${table} ${col}=${v}`), c),
      order: (col: string) => (steps.push(`${table} order ${col}`), c),
      maybeSingle: () => take(),
      then: (ok: (r: Reply) => unknown, bad?: (e: unknown) => unknown) => take().then(ok, bad),
    };
    return c;
  }
  return { client: { from: (t: string) => chain(t) } as never, steps };
}

describe("the rail", () => {
  it("asks what the web's rail asks", () => {
    const web = readFileSync("src/components/showcase/ShowcaseRail.tsx", "utf8");
    const template = web.match(/`(id, title, cover_url[^`]*)`/)?.[1];
    expect(template).toBeDefined();
    const asked = (withStyle: boolean) => template!.replace('${withStyle ? " color, emoji," : ""}', withStyle ? " color, emoji," : "");
    expect(railColumns(true)).toBe(asked(true));
    expect(railColumns(false)).toBe(asked(false));
  });

  it("reads someone's boards in their order, cover, colour and emoji as the web draws them", async () => {
    const f = fake({
      showcases: [
        {
          data: [
            {
              id: "b1",
              title: "Summer",
              cover_url: null,
              color: "violet",
              emoji: "🔥",
              showcase_items: [
                { media_url: null, poster_url: null, position: 2, created_at: "2026-01-02", shots: { media_url: "https://x/2.mp4", poster_url: "https://x/2.jpg" } },
                { media_url: "https://x/1.jpg", poster_url: null, position: 1, created_at: "2026-01-01" },
              ],
            },
            { id: "b2", title: "Clips", cover_url: null, showcase_items: [{ media_url: "https://x/c.mp4", poster_url: null }] },
          ],
          error: null,
        },
      ],
    });
    const boards = await loadBoards(f.client, "u1");
    expect(f.steps).toEqual([
      `showcases select ${railColumns(true)}`,
      "showcases user_id=u1",
      "showcases order position",
      "showcases order created_at",
    ]);
    expect(boards[0]).toMatchObject({ id: "b1", title: "Summer", cover: "https://x/1.jpg", coverIsVideo: false, count: 2, emoji: "🔥" });
    expect(boards[0].ring).toBe("#c084fc");
    expect(boards[1]).toMatchObject({ cover: "https://x/c.mp4", coverIsVideo: true, ring: null, emoji: null });
  });

  it("asks again without colour and emoji only when the database lacks them", async () => {
    const f = fake({
      showcases: [
        { data: null, error: { code: "42703", message: "column showcases.color does not exist" } },
        { data: [{ id: "b", title: "T", cover_url: null, showcase_items: [] }], error: null },
      ],
    });
    const boards = await loadBoards(f.client, "u1");
    expect(f.steps.filter((s) => s.includes("select"))).toEqual([
      `showcases select ${railColumns(true)}`,
      `showcases select ${railColumns(false)}`,
    ]);
    expect(boards).toHaveLength(1);
  });

  it("a failed read is no rail, not a crash", async () => {
    const f = fake({ showcases: [{ data: null, error: { code: "500", message: "down" } }] });
    expect(await loadBoards(f.client, "u1")).toEqual([]);
  });
});

describe("playing a board", () => {
  it("asks for its items as the web's player does", () => {
    expect(readFileSync("src/app/(app)/showcase/[showcaseId]/page.tsx", "utf8")).toContain(`"${BOARD_ITEM_COLUMNS}"`);
  });

  const owner = { data: { display_name: "Ana", username: "ana", avatar_hue: 10, avatar_url: null }, error: null };

  it("one you may not see is the same as one that is not there", async () => {
    const f = fake({ showcases: [{ data: null, error: null }] });
    expect(await loadBoard(f.client, "b1")).toBeNull();
  });

  it("a refused read is said, not shown as missing", async () => {
    await expect(loadBoard(fake({ showcases: [{ data: null, error: { message: "x" } }] }).client, "b1")).rejects.toThrow();
    await expect(
      loadBoard(
        fake({
          showcases: [{ data: { id: "b1", user_id: "u1", title: "T" }, error: null }],
          showcase_items: [{ data: null, error: { message: "x" } }],
          profiles: [owner],
        }).client,
        "b1",
      ),
    ).rejects.toThrow();
  });

  it("plays in board order; a kept Show by its own id with its stickers, a Shot or upload without", async () => {
    const f = fake({
      showcases: [{ data: { id: "b1", user_id: "u1", title: "Summer" }, error: null }],
      showcase_items: [
        {
          data: [
            {
              id: "i2",
              kind: "shot",
              media_url: null,
              poster_url: null,
              caption: null,
              position: 2,
              created_at: "2026-01-02",
              shows: null,
              shots: { id: "sh", media_url: "https://x/s.mp4", poster_url: "https://x/s.jpg", caption: "clip", created_at: "2026-01-02", track: null },
            },
            {
              id: "i1",
              kind: "show",
              media_url: null,
              poster_url: null,
              caption: null,
              position: 1,
              created_at: "2026-01-01",
              shows: {
                id: "show-9",
                media_url: "https://x/a.jpg",
                poster_url: null,
                caption: "hi",
                created_at: "2026-01-01",
                track: null,
                layers: [{ id: "t", type: "text", x: 0.5, y: 0.5, scale: 1, rotation: 0, look: 0, payload: { text: "yo" } }],
              },
              shots: null,
            },
          ],
          error: null,
        },
      ],
      profiles: [owner],
    });
    const board = await loadBoard(f.client, "b1");
    expect(f.steps).toContain(`showcase_items select ${BOARD_ITEM_COLUMNS}`);
    expect(f.steps).toContain("showcase_items showcase_id=b1");
    expect(f.steps).toContain("profiles id=u1");
    expect(board!.title).toBe("Summer");
    expect(board!.items.map((i) => i.id)).toEqual(["show-9", "i2"]);
    expect(board!.reactable).toEqual([true, false]);
    expect(board!.items[0].layers).toHaveLength(1);
    expect(board!.items[1].layers).toEqual([]);
    expect(board!.items[1]).toMatchObject({ media_url: "https://x/s.mp4", poster_url: "https://x/s.jpg", caption: "clip", user_id: "u1" });
    expect(board!.items[0].poster_url).toBeNull();
    expect(board!.items[0].author).toEqual({ name: "Ana", username: "ana", hue: 10, avatarUrl: null });
  });
});

describe("the screens", () => {
  const rail = code("apps/mobile/src/showcase/ShowcaseRail.tsx");
  const viewer = code("apps/mobile/app/shows/[showId].tsx");
  const player = code("apps/mobile/app/showcase/[showcaseId]/index.tsx");

  it("the rail sits between the profile header and its tabs, not on a locked account", () => {
    const profile = code("apps/mobile/app/u/[username].tsx");
    const at = profile.indexOf("{!view.locked && <ShowcaseRail userId={p.id} />}");
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(profile.indexOf("<View style={styles.tabBar}>"));
  });

  it("the rail is the web's sizes and opens the board", () => {
    expect(rail).toMatch(/const TILE = 56;/);
    expect(rail).toMatch(/borderRadius: 18,/);
    expect(rail).toMatch(/onPress=\{\(\) => router\.push\(`\/showcase\/\$\{b\.id\}`\)\}/);
    expect(rail).toMatch(/if \(!boards \|\| boards\.length === 0\) return null;/);
  });

  it("a board plays through the Show screen, without its menu, saying where you are", () => {
    expect(player).toMatch(/board=\{\{ title: board\.title, reactable: board\.reactable\[idx\] \?\? false \}\}/);
    expect(player).toMatch(/onNext=\{\(\) => \(idx < board\.items\.length - 1 \? setIdx\(idx \+ 1\) : close\(\)\)\}/);
    expect(viewer).toMatch(/const hasMenu = !board && safetyRows\(target, viewerId\)\.length > 0;/);
    expect(viewer).toMatch(/\{board \? `\$\{board\.title\} · \$\{idx \+ 1\} of \$\{total\}` : timeAgo\(show\.created_at\)\}/);
  });

  it("only a Show on a board takes a view", () => {
    expect(viewer).toMatch(/const countsView = board \? board\.reactable : true;\s*useEffect\(\(\) => \{\s*if \(!countsView\) return;\s*markWatched/);
  });
});
