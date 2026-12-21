import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  ADD_LIMIT,
  ADD_SHOT_COLUMNS,
  ADD_SHOW_COLUMNS,
  EDIT_WORDS,
  addOptions,
  loadAddable,
  nextPosition,
  phoneRelease,
  storedOrder,
  tileAt,
  tileHeight,
  type Addable,
} from "../apps/mobile/src/showcase/edit";
import { releaseOnServer } from "../apps/mobile/src/media/release";
import type { BoardEntry } from "../packages/core/src/showcase-board";

/**
 * Editing a Showcase on the phone (21 Dec 2026): the owner's side of the
 * web's ShowcaseGrid. The helpers are driven; the screen is read. The
 * writes are core's showcase-edit, which tests/showcase-board.test.ts
 * already drives.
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

const WEB_GRID = readFileSync("src/components/showcase/ShowcaseGrid.tsx", "utf8");
const WEB_PAGE = readFileSync("src/app/(app)/showcase/[showcaseId]/grid/page.tsx", "utf8");

const entry = (over: Partial<BoardEntry>): BoardEntry =>
  ({
    itemId: "i",
    playId: "p",
    kind: "show",
    media: "https://x/m.jpg",
    thumb: "https://x/m.jpg",
    thumbIsVideo: false,
    caption: null,
    createdAt: "",
    track: null,
    show: null,
    reactable: true,
    ownFile: null,
    expiresAt: null,
    ...over,
  }) as BoardEntry;

describe("the web's words", () => {
  it("every sentence is the web's", () => {
    for (const words of Object.values(EDIT_WORDS)) expect(WEB_GRID).toContain(words);
  });
});

describe("loadAddable", () => {
  it("reads what the web page reads for the owner, Shows then Shots", async () => {
    expect(WEB_PAGE).toContain(`.select("${ADD_SHOW_COLUMNS}")`);
    expect(WEB_PAGE).toContain(`.select("${ADD_SHOT_COLUMNS}")`);
    expect(WEB_PAGE).toContain(`.limit(${ADD_LIMIT})`);
    const steps: string[] = [];
    const rows: Record<string, unknown[]> = {
      shows: [{ id: "a", media_url: "https://x/a.mp4", poster_url: "https://x/a.jpg" }],
      shots: [{ id: "b", media_url: "https://x/b.mp4", poster_url: null }],
    };
    const client = {
      from: (t: string) => {
        const c = {
          select: (s: string) => (steps.push(`${t} select ${s}`), c),
          eq: (k: string, v: string) => (steps.push(`${t} ${k}=${v}`), c),
          order: (k: string, o: { ascending: boolean }) => (steps.push(`${t} order ${k} ${o.ascending}`), c),
          limit: (n: number) => (steps.push(`${t} limit ${n}`), c),
          then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: rows[t], error: null }).then(ok),
        };
        return c;
      },
    };
    const got = await loadAddable(client as never, "u1");
    expect(steps).toEqual(
      expect.arrayContaining(["shows user_id=u1", "shots user_id=u1", "shows order created_at false", "shots limit 60"]),
    );
    expect(got).toEqual([
      { kind: "show", id: "a", media: "https://x/a.mp4", poster: "https://x/a.jpg" },
      { kind: "shot", id: "b", media: "https://x/b.mp4", poster: null },
    ]);
  });
});

describe("addOptions", () => {
  it("leaves out a Show already on the board by its id, and a Shot by its media", () => {
    const addable: Addable[] = [
      { kind: "show", id: "s1", media: "m1", poster: null },
      { kind: "show", id: "s2", media: "m2", poster: null },
      { kind: "shot", id: "t1", media: "m3", poster: null },
      { kind: "shot", id: "t2", media: "m4", poster: null },
    ];
    const entries = [
      entry({ kind: "show", playId: "s1" }),
      // A Shot's item plays under its item id, so only the media matches.
      entry({ kind: "shot", playId: "item-9", media: "m3" }),
      // A Show with a Shot's id is not that Shot.
      entry({ kind: "show", playId: "t2" }),
    ];
    expect(addOptions(addable, entries).map((a) => a.id)).toEqual(["s2", "t2"]);
  });
});

describe("positions", () => {
  it("added items go after everything, whatever positions it holds", () => {
    expect(nextPosition([1, 2, 3], new Map([["a", 0], ["b", 1], ["c", 2]]))).toBe(3);
    expect(nextPosition([1, 2], new Map([["a", 0], ["b", 7]]))).toBe(8);
    expect(nextPosition([1, 2, 3], new Map())).toBe(3);
    expect(nextPosition([], new Map())).toBe(0);
  });

  it("a failed save puts the grid back in its stored order", () => {
    const list = [{ itemId: "c" }, { itemId: "a" }, { itemId: "b" }];
    expect(storedOrder(list, new Map([["a", 0], ["b", 1], ["c", 2]])).map((e) => e.itemId)).toEqual(["a", "b", "c"]);
  });
});

describe("tileAt", () => {
  const g = { tile: 100, gap: 4, cols: 3 };
  it("is 3:4", () => expect(tileHeight(g)).toBe(133));

  it("finds the tile under a point, and nothing over a gap or past the end", () => {
    expect(tileAt(0, 0, g, 5)).toBe(0);
    expect(tileAt(100, 133, g, 5)).toBe(0);
    expect(tileAt(102, 10, g, 5)).toBe(-1);
    expect(tileAt(104, 10, g, 5)).toBe(1);
    expect(tileAt(250, 10, g, 5)).toBe(2);
    expect(tileAt(10, 135, g, 5)).toBe(-1);
    expect(tileAt(10, 137, g, 5)).toBe(3);
    expect(tileAt(110, 140, g, 5)).toBe(4);
    expect(tileAt(220, 140, g, 5)).toBe(-1);
    expect(tileAt(320, 10, g, 5)).toBe(-1);
    expect(tileAt(-1, 10, g, 5)).toBe(-1);
    expect(tileAt(10, -200, g, 5)).toBe(-1);
    expect(tileAt(-200, 10, g, 5)).toBe(-1);
  });
});

describe("the phone's release", () => {
  it("sends the files it is given, signed with the token it asks for", async () => {
    const sent: { url: string; auth: string; body: string }[] = [];
    const release = phoneRelease({
      fetch: async (url, init) => (sent.push({ url, auth: init.headers.authorization, body: init.body }), { ok: true }),
      origin: "https://site",
      token: async () => "tok",
    });
    const files = [{ bucket: "show-media", path: "u/showcase-1-0.jpeg" }];
    expect(await release({ files } as never)).toBe(true);
    expect(sent).toEqual([{ url: "https://site/api/media/release", auth: "Bearer tok", body: JSON.stringify({ files }) }]);
  });

  it("without a token sends nothing and says so; with no files sends nothing", async () => {
    let calls = 0;
    const fetch = async () => (calls++, { ok: true });
    expect(await phoneRelease({ fetch, origin: "o", token: async () => null })({ files: [{ bucket: "b", path: "p" }] } as never)).toBe(false);
    expect(await releaseOnServer({ fetch, origin: "o", token: "t", files: [] })).toBe(true);
    expect(calls).toBe(0);
  });
});

describe("the screen", () => {
  const page = code("apps/mobile/app/showcase/[showcaseId]/grid.tsx");
  const sheets = code("apps/mobile/src/showcase/OwnerSheets.tsx");

  it("only the owner reads what can be added, and only the owner gets the menu", () => {
    expect(page).toMatch(/const owner = !!found && me\.data\.user\?\.id === found\.userId;/);
    expect(page).toMatch(/const options = owner && found \? await loadAddable\(/);
    expect(page).toMatch(/const right = !isOwner \? undefined : editing \?/);
    expect(page).toMatch(/onLongPress=\{isOwner \? startEditing : undefined\}\s*delayLongPress=\{STRIP_HOLD_MS\}/);
  });

  it("Done saves the order and puts it back if the save fails", () => {
    expect(page).toMatch(
      /const problem = await saveBoardOrder\(supabase as never, order, stored\.current\);[\s\S]*?if \(problem\) \{\s*setNote\(problem\);\s*setEntries\(\(list\) => storedOrder\(list, stored\.current\)\);\s*return;\s*\}\s*stored\.current = new Map\(order\.map/,
    );
  });

  it("a minus removes, asking first only when the Show would be deleted for good", () => {
    expect(page).toMatch(/if \(!removalMayDelete\(entry\)\) \{\s*void remove\(entry\);\s*return;\s*\}\s*Alert\.alert\(EDIT_WORDS\.removeTitle/);
    expect(page).toMatch(/await removeBoardItem\(supabase as never, release, entry\.itemId, entry\.ownFile\)/);
  });

  it("delete releases the board's own files, cover included, and leaves", () => {
    // The cover as it is now (Edit cover can change it): tests/mobile-showcase-cover.test.ts.
    expect(page).toMatch(/const ownFiles = \[\.\.\.entries\.map\(\(e\) => e\.ownFile\), coverUrl\];/);
    expect(page).toMatch(/await deleteBoard\(supabase as never, release, board\.id, ownFiles\);\s*if \(problem\) \{\s*setNote\(problem\);\s*return;\s*\}\s*router\.replace\("\/profile"\);/);
    expect(page).toContain("Alert.alert(`Delete ${title}?`, EDIT_WORDS.deleteBody");
  });

  it("adding puts the picks after everything and reads the board again", () => {
    expect(page).toMatch(/await addBoardItems\(supabase as never, grid\.id, picks, nextPosition\(entries, stored\.current\)\)/);
    expect(page).toMatch(/options=\{addOptions\(addable, entries\)\}/);
  });

  it("a drag moves the tile under the finger; the page doesn't scroll while editing", () => {
    expect(page).toMatch(/const to = tileAt\(x - gridAt\.current\.x, y - gridAt\.current\.y, tileGrid, list\.length\);/);
    expect(page).toMatch(/const next = moveItem\(list, from, to\);/);
    expect(page).toContain("scrollEnabled={!editing}");
  });

  it("the menu has the web's rows, in its order", () => {
    // 21 Dec 2026 (later): Edit cover joined, first, as on the web.
    const rows = ["Edit cover", "Rename", "Rearrange or remove", "Add Shows", "Delete Showcase"];
    const at = rows.map((r) => sheets.indexOf(`label="${r}"`));
    expect(at.every((n, i) => n > -1 && (i === 0 || n > at[i - 1]))).toBe(true);
    for (const row of rows) {
      expect(sheets).toContain(`label="${row}"`);
      expect(WEB_GRID).toMatch(new RegExp(`>\\s*${row}\\s*</MenuRow>`));
    }
  });
});
