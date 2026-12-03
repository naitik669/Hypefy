import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  boardEntries,
  coverChoices,
  moveItem,
  positionChanges,
  removalMayDelete,
  archiveDaysLeft,
  archiveBadge,
  startIndex,
  wasStripHold,
  cleanTitle,
  type BoardRow,
} from "@/lib/showcase-board";
import {
  addBoardItems,
  deleteBoard,
  removeBoardItem,
  renameBoard,
  saveBoardOrder,
  setBoardCover,
} from "@/lib/showcase-edit";

const BASE = "https://x.supabase.co/storage/v1/object/public";
const UID = "11111111-1111-1111-1111-111111111111";

function row(p: Partial<BoardRow> & { id: string }): BoardRow {
  return {
    kind: "show",
    media_url: null,
    poster_url: null,
    caption: null,
    position: 0,
    created_at: "2026-12-01T00:00:00Z",
    shows: null,
    shots: null,
    ...p,
  };
}

const show = (id: string, media: string, extra: Partial<NonNullable<BoardRow["shows"]>> = {}) => ({
  id,
  media_url: media,
  caption: null,
  created_at: "2026-11-30T00:00:00Z",
  ...extra,
});

describe("reading a board", () => {
  it("a kept Show plays under the SHOW's id, so hype and reply reach a real Show", () => {
    const [e] = boardEntries([row({ id: "item-1", shows: show("show-9", `${BASE}/show-media/u/a.jpg`) })]);
    expect(e.playId).toBe("show-9");
    expect(e.itemId).toBe("item-1");
    expect(e.reactable).toBe(true);
  });

  it("an upload and a Shot cannot be hyped or replied to from the board", () => {
    const entries = boardEntries([
      row({ id: "u", kind: "upload", media_url: `${BASE}/show-media/u/x.jpg`, position: 0 }),
      row({
        id: "s",
        kind: "shot",
        position: 1,
        shots: { id: "shot-1", media_url: `${BASE}/shot-media/u/a.mp4`, poster_url: null, caption: null, created_at: "x" },
      }),
    ]);
    expect(entries.map((e) => [e.playId, e.reactable])).toEqual([
      ["u", false],
      ["s", false],
    ]);
  });

  it("a photo is never a video thumb; a video with no poster is", () => {
    const [photo, clip, posted] = boardEntries([
      row({ id: "a", position: 0, shows: show("1", `${BASE}/post-images/u/1-1.jpg`) }),
      row({ id: "b", position: 1, shows: show("2", `${BASE}/show-media/u/2.mp4`) }),
      row({ id: "c", position: 2, shows: show("3", `${BASE}/show-media/u/3.mp4`, { poster_url: `${BASE}/show-media/u/3.jpg` }) }),
    ]);
    expect(photo.thumbIsVideo).toBe(false);
    expect(clip.thumbIsVideo).toBe(true);
    expect(posted).toMatchObject({ thumb: `${BASE}/show-media/u/3.jpg`, thumbIsVideo: false });
  });

  it("is in board order and drops items whose source is gone", () => {
    const entries = boardEntries([
      row({ id: "late", position: 2, shows: show("2", "b.jpg") }),
      row({ id: "gone", position: 0, shows: null }),
      row({ id: "early", position: 1, shows: show("1", "a.jpg") }),
    ]);
    expect(entries.map((e) => e.itemId)).toEqual(["early", "late"]);
  });

  it("only an upload carries a file of its own", () => {
    const [up, kept] = boardEntries([
      row({ id: "u", kind: "upload", media_url: "own.jpg", position: 0 }),
      row({ id: "k", position: 1, shows: show("1", "shows-own.jpg") }),
    ]);
    expect(up.ownFile).toBe("own.jpg");
    expect(kept.ownFile).toBeNull();
  });

  it("offers only items with a real still as a cover", () => {
    const entries = boardEntries([
      row({ id: "a", position: 0, shows: show("1", "a.jpg") }),
      row({ id: "b", position: 1, shows: show("2", "b.mp4") }),
    ]);
    expect(coverChoices(entries).map((e) => e.itemId)).toEqual(["a"]);
  });

  it("warns before removing a Show only once its archive days have run out", () => {
    const now = Date.parse("2026-12-03T00:00:00Z");
    // Ended 40 days ago: past the 30-day archive, so removing it deletes it.
    expect(removalMayDelete({ kind: "show", expiresAt: "2026-10-24T00:00:00Z" }, now)).toBe(true);
    // Ended yesterday: it just goes back to the archive.
    expect(removalMayDelete({ kind: "show", expiresAt: "2026-12-02T00:00:00Z" }, now)).toBe(false);
    // Still up.
    expect(removalMayDelete({ kind: "show", expiresAt: "2026-12-04T00:00:00Z" }, now)).toBe(false);
    expect(removalMayDelete({ kind: "upload", expiresAt: null }, now)).toBe(false);
  });

  it("counts archive days from when the Show ended", () => {
    const now = Date.parse("2026-12-03T12:00:00Z");
    expect(archiveDaysLeft("2026-12-04T00:00:00Z", now)).toBeNull();
    expect(archiveDaysLeft("2026-12-03T00:00:00Z", now)).toBe(30);
    expect(archiveDaysLeft("2026-11-06T00:00:00Z", now)).toBe(3);
    expect(archiveDaysLeft("2026-10-01T00:00:00Z", now)).toBe(0);
    expect(archiveDaysLeft(null, now)).toBeNull();
  });

  it("an archive tile counts down, warns in the last 3 days, and a kept Show says so", () => {
    expect(archiveBadge(12, false)).toEqual({ text: "12 days left", warn: false });
    expect(archiveBadge(4, false).warn).toBe(false);
    expect(archiveBadge(3, false)).toEqual({ text: "3 days left", warn: true });
    expect(archiveBadge(1, false)).toEqual({ text: "1 day left", warn: true });
    expect(archiveBadge(0, false)).toEqual({ text: "Leaving today", warn: true });
    expect(archiveBadge(2, true)).toEqual({ text: "In a Showcase", warn: false });
  });
});

describe("small decisions", () => {
  it("starts where ?at= says, clamped to the board", () => {
    expect(startIndex("2", 5)).toBe(2);
    expect(startIndex("9", 5)).toBe(4);
    expect(startIndex("-1", 5)).toBe(0);
    expect(startIndex("x", 5)).toBe(0);
    expect(startIndex(undefined, 5)).toBe(0);
  });

  it("moves one item and leaves the rest in order", () => {
    expect(moveItem(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a", "b"], 0, 5)).toEqual(["a", "b"]);
  });

  it("writes only the positions that changed", () => {
    const current = new Map([
      ["a", 0],
      ["b", 1],
      ["c", 2],
    ]);
    expect(positionChanges(["a", "c", "b"], current)).toEqual([
      { id: "c", position: 1 },
      { id: "b", position: 2 },
    ]);
  });

  it("a long still press opens the strip; a short or moving one does not", () => {
    expect(wasStripHold({ dx: 2, dy: 3, ms: 600 })).toBe(true);
    expect(wasStripHold({ dx: 0, dy: 0, ms: 200 })).toBe(false);
    expect(wasStripHold({ dx: 40, dy: 0, ms: 600 })).toBe(false);
  });

  it("a title is trimmed and 1 to 40 characters", () => {
    expect(cleanTitle("  Goa  ")).toBe("Goa");
    expect(cleanTitle("   ")).toBeNull();
    expect(cleanTitle("x".repeat(41))).toBeNull();
  });
});

/**
 * A stand-in for the Supabase client: records every call, and answers each
 * write with the rows the test says it touched.
 */
function stub(answer: (table: string, op: string) => { data: unknown; error: unknown }) {
  const calls: { table: string; op: string; payload?: unknown; eq?: [string, unknown] }[] = [];
  const client = {
    from(table: string) {
      const call: (typeof calls)[number] = { table, op: "" };
      calls.push(call);
      const b = {
        update(p: unknown) { call.op = "update"; call.payload = p; return b; },
        delete() { call.op = "delete"; return b; },
        insert(p: unknown) { call.op = "insert"; call.payload = p; return b; },
        eq(c: string, v: unknown) { call.eq = [c, v]; return b; },
        select() { return b; },
        then(ok: (v: unknown) => unknown) { return Promise.resolve(answer(table, call.op)).then(ok); },
      };
      return b;
    },
  };
  return { client: client as never, calls };
}

const one = () => ({ data: [{ id: "x" }], error: null });
const none = () => ({ data: [], error: null });

describe("editing a board", () => {
  it("a write that matched no row is a failure, not a success", async () => {
    // Postgres says nothing when RLS hides every row; PR 136's lesson.
    const { client } = stub(none);
    expect(await renameBoard(client, "b", "New name")).not.toBeNull();
    expect(await setBoardCover(client, async () => true, "b", "c.jpg", null)).not.toBeNull();
    expect(await removeBoardItem(client, async () => true, "i", null)).not.toBeNull();
    expect(await deleteBoard(client, async () => true, "b", [])).not.toBeNull();
    expect(await saveBoardOrder(client, ["b", "a"], new Map([["a", 0], ["b", 1]]))).not.toBeNull();
  });

  it("renames with the trimmed title, and refuses an empty one without writing", async () => {
    const { client, calls } = stub(one);
    expect(await renameBoard(client, "b", "  Goa '26 ")).toBeNull();
    expect(calls[0]).toMatchObject({ table: "showcases", op: "update", payload: { title: "Goa '26" }, eq: ["id", "b"] });
    const empty = stub(one);
    expect(await renameBoard(empty.client, "b", "   ")).not.toBeNull();
    expect(empty.calls).toHaveLength(0);
  });

  it("releases an uploaded cover once it is replaced, and not before", async () => {
    const released: unknown[] = [];
    const release = async (w: { files: unknown[] }) => (released.push(...w.files), true);
    const old = `${BASE}/show-media/${UID}/showcase-cover-1.jpg`;
    const { client } = stub(one);
    expect(await setBoardCover(client, release, "b", "new.jpg", old)).toBeNull();
    expect(released).toEqual([{ bucket: "show-media", path: `${UID}/showcase-cover-1.jpg` }]);

    // Picking the cover it already has releases nothing: the file is in use.
    const same: unknown[] = [];
    await setBoardCover(stub(one).client, async (w) => (same.push(...w.files), true), "b", old, old);
    expect(same).toEqual([]);

    const failed: unknown[] = [];
    const nope = stub(none);
    await setBoardCover(nope.client, async (w) => (failed.push(...w.files), true), "b", "new.jpg", old);
    expect(failed).toEqual([]);
  });

  it("removing an upload releases its file; removing a kept Show releases nothing", async () => {
    const released: unknown[] = [];
    const release = async (w: { files: unknown[] }) => (released.push(...w.files), true);
    const { client, calls } = stub(one);
    await removeBoardItem(client, release, "i1", `${BASE}/show-media/${UID}/showcase-1.jpg`);
    await removeBoardItem(client, release, "i2", null);
    expect(calls.map((c) => [c.table, c.op, c.eq])).toEqual([
      ["showcase_items", "delete", ["id", "i1"]],
      ["showcase_items", "delete", ["id", "i2"]],
    ]);
    expect(released).toEqual([{ bucket: "show-media", path: `${UID}/showcase-1.jpg` }]);
  });

  it("saving an order writes only what moved", async () => {
    const { client, calls } = stub(one);
    expect(await saveBoardOrder(client, ["a", "c", "b"], new Map([["a", 0], ["b", 1], ["c", 2]]))).toBeNull();
    expect(calls.map((c) => [c.payload, c.eq])).toEqual([
      [{ position: 1 }, ["id", "c"]],
      [{ position: 2 }, ["id", "b"]],
    ]);
  });

  it("adds picks at the end, in the order picked", async () => {
    const { client, calls } = stub(() => ({ data: [{ id: 1 }, { id: 2 }], error: null }));
    expect(
      await addBoardItems(client, "b", [{ kind: "shot", id: "s1" }, { kind: "show", id: "w1" }], 4),
    ).toBeNull();
    expect(calls[0].payload).toEqual([
      { showcase_id: "b", kind: "shot", position: 4, show_id: null, shot_id: "s1" },
      { showcase_id: "b", kind: "show", position: 5, show_id: "w1", shot_id: null },
    ]);
  });

  it("adding reports a failure when fewer rows came back than were sent", async () => {
    const { client } = stub(() => ({ data: [{ id: 1 }], error: null }));
    expect(await addBoardItems(client, "b", [{ kind: "show", id: "a" }, { kind: "show", id: "b" }], 0)).not.toBeNull();
  });

  it("deleting a board releases its own files after the row is gone, never before", async () => {
    const order: string[] = [];
    const { client } = stub((t, op) => (order.push(`${t}.${op}`), one()));
    await deleteBoard(
      client,
      async (w) => (order.push(`release:${w.files.length}`), true),
      "b",
      [`${BASE}/show-media/${UID}/showcase-1.jpg`, null, "not-a-storage-url"],
    );
    expect(order).toEqual(["showcases.delete", "release:1"]);

    const kept: string[] = [];
    const nope = stub(none);
    await deleteBoard(nope.client, async () => (kept.push("released"), true), "b", [`${BASE}/show-media/${UID}/a.jpg`]);
    expect(kept).toEqual([]);
  });
});

/** Source checks, only for what cannot be run here: JSX wiring. Comments are stripped first. */
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");

describe("wiring", () => {
  const viewer = strip(readFileSync("src/components/shows/ShowViewer.tsx", "utf8"));
  const player = strip(readFileSync("src/app/(app)/showcase/[showcaseId]/page.tsx", "utf8"));

  it("the reply and hype bar is hidden where there is no Show row to write to", () => {
    // The condition that opens the block holding the reply field.
    const input = viewer.indexOf("value={reply}");
    const open = viewer.lastIndexOf("{!menuOpen", input);
    const gate = viewer.slice(open, viewer.indexOf("&& (", open));
    expect(gate).toMatch(/show\.reactable !== false/);
  });

  it("a board's player opens the strip on a hold and links to the grid page", () => {
    const up = viewer.slice(viewer.indexOf("function onPressUp"), viewer.indexOf("function onPressCancel"));
    expect(up).toMatch(/board &&\s*wasStripHold\(/);
    expect(up).toMatch(/setStripOpen\(true\)/);
    expect(viewer).toMatch(/href=\{`\/showcase\/\$\{board\.id\}\/grid`\}/);
  });

  it("the strip holds the clock and the video", () => {
    const clocks = viewer.match(/if \(paused \|\| menuOpen \|\| viewersOpen \|\| stripOpen\)/g) ?? [];
    expect(clocks).toHaveLength(2);
  });

  it("the player plays each item under its playId and starts at ?at=", () => {
    expect(player).toMatch(/id: e\.playId/);
    expect(player).toMatch(/reactable: e\.reactable/);
    expect(player).toMatch(/startIdx=\{startIndex\(at, items\.length\)\}/);
  });

  it("profile covers are smaller than the 84px profile picture", () => {
    const rail = strip(readFileSync("src/components/showcase/ShowcaseRail.tsx", "utf8"));
    const avatar = strip(readFileSync("src/components/profile/ProfileAvatar.tsx", "utf8"));
    const avatarPx = Number(/size = (\d+)/.exec(avatar)?.[1]);
    const sizes = [...rail.matchAll(/\bh-\[(\d+)px\]/g)].map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThanOrEqual(2);
    for (const px of sizes) expect(px).toBeLessThan(avatarPx);
  });

  it("Your Shows' archive tiles count down instead of saying Off air", () => {
    const shows = strip(readFileSync("src/app/(app)/shows/page.tsx", "utf8"));
    const shelf = shows.slice(shows.indexOf("archive.map("));
    expect(shelf).toMatch(/archiveBadge\(\s*archiveDaysLeft\(s\.expires_at\)/);
    expect(shelf).toMatch(/s\.showcase_items\?\.length/);
    expect(shelf).toMatch(/warn=\{b\.warn\}/);
    expect(shelf).not.toMatch(/badge="Off air"/);
    const tile = shows.slice(shows.indexOf("function Tile"), shows.indexOf("export default"));
    expect(tile).toMatch(/warn \? "text-hype" : "text-white"/);
  });
});
