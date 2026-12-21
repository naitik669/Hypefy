import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  HOLD_MS,
  LIFT_SCALE,
  SLOP_PX,
  WIGGLE_DEG,
  WIGGLE_MS,
  brokeHold,
  dragStep,
  moveTo,
  orderChanged,
  playlistAt,
  slotXY,
  type ShelfGrid,
} from "../apps/mobile/src/library/arrange";
import { ORDER_FAILED, applyOrder, saveOrder } from "../apps/mobile/src/library/shelf";

/**
 * Arranging the Library's Playlists shelf on the phone (21 Dec 2026): the
 * web's FolderShelf hold-and-drag. The gesture's numbers and rules are
 * driven; the touch wiring is read as text with comments stripped.
 */

function code(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const WEB = code("src/components/saved/FolderShelf.tsx");
const WEB_SCREEN = code("src/components/saved/SavedScreen.tsx");
const CSS = readFileSync("src/app/globals.css", "utf8");
const SHELF = code("apps/mobile/src/library/Shelf.tsx");
const LIBRARY = code("apps/mobile/app/library.tsx");

const G: ShelfGrid = { size: 100, rowH: 140, gapX: 12, gapY: 16, cols: 3 };

describe("the web's numbers", () => {
  it("hold, slop, lift and the rock", () => {
    expect(WEB).toContain(`const HOLD_MS = ${HOLD_MS};`);
    expect(WEB).toContain(`const SLOP_PX = ${SLOP_PX};`);
    expect(WEB).toContain(`scale(${LIFT_SCALE})`);
    expect(CSS).toMatch(new RegExp(`rotate\\(-${WIGGLE_DEG}deg\\)[\\s\\S]*?rotate\\(${WIGGLE_DEG}deg\\)`));
    expect(CSS).toContain(`animation: folder-wiggle ${WIGGLE_MS / 1000}s ease-in-out infinite;`);
  });
});

describe("the grid", () => {
  it("three to a row, Everything in slot 0", () => {
    expect(slotXY(0, G)).toEqual({ x: 0, y: 0 });
    expect(slotXY(2, G)).toEqual({ x: 224, y: 0 });
    expect(slotXY(4, G)).toEqual({ x: 112, y: 156 });
  });
  it("a point over a playlist names it; Everything and the gaps name nothing", () => {
    expect(playlistAt(50, 50, G, 5)).toBe(-1); // Everything
    expect(playlistAt(150, 50, G, 5)).toBe(0);
    expect(playlistAt(106, 50, G, 5)).toBe(-1); // the gap after Everything
    expect(playlistAt(218, 50, G, 5)).toBe(-1); // the gap after the first playlist
    expect(playlistAt(50, 145, G, 5)).toBe(-1); // the gap between rows
    expect(playlistAt(50, 200, G, 5)).toBe(2); // slot 3, second row
    expect(playlistAt(250, 200, G, 2)).toBe(-1); // past the last playlist
  });
});

describe("dragging", () => {
  it("moveTo is the web's filter-then-splice", () => {
    expect(moveTo(["a", "b", "c", "d"], "a", 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveTo(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
    expect(WEB).toMatch(/const next = live\.filter\(\(id\) => id !== d\.id\);\s*next\.splice\(to, 0, d\.id\);/);
  });

  const start = { id: "a", order: ["a", "b", "c"], start: { x: 150, y: 50 }, slot0: 1 };

  it("over its own slot nothing moves, and the tile follows the finger", () => {
    const s = dragStep(start, { x: 160, y: 60 }, G);
    expect(s.order).toBe(start.order);
    expect([s.dx, s.dy]).toEqual([10, 10]);
  });
  it("over another playlist it takes that place, and stays under the finger from its new slot", () => {
    // Finger to the middle of slot 2 (b): a moves to index 1, its slot is now 2.
    const s = dragStep(start, { x: 274, y: 50 }, G);
    expect(s.order).toEqual(["b", "a", "c"]);
    // Finger moved +124 in x; the slot moved +112; the offset is the rest.
    expect([s.dx, s.dy]).toEqual([12, 0]);
  });
  it("over Everything or a gap, nothing moves", () => {
    expect(dragStep(start, { x: 40, y: 40 }, G).order).toBe(start.order);
    expect(dragStep(start, { x: 106, y: 40 }, G).order).toBe(start.order);
  });
  it("only a changed order is saved, and a moved finger before the hold is a scroll", () => {
    expect(orderChanged(["a", "b"], ["a", "b"])).toBe(false);
    expect(orderChanged(["a", "b"], ["b", "a"])).toBe(true);
    expect(brokeHold({ x: 0, y: 0 }, { x: SLOP_PX, y: 0 })).toBe(false);
    expect(brokeHold({ x: 0, y: 0 }, { x: 0, y: -(SLOP_PX + 1) })).toBe(true);
  });
});

describe("saving the order", () => {
  it("renumbers at once, as the web's optimistic setFolders", () => {
    const f = [{ id: "a", position: 0, name: "A" }, { id: "b", position: 1, name: "B" }];
    expect(applyOrder(f, ["b", "a"])).toEqual([{ id: "b", position: 0, name: "B" }, { id: "a", position: 1, name: "A" }]);
    expect(applyOrder(f, ["b", "gone"])).toEqual([{ id: "b", position: 0, name: "B" }]);
  });
  it("through reorder_folders, false when refused", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    expect(await saveOrder({ rpc } as never, ["b", "a"])).toBe(true);
    expect(rpc).toHaveBeenCalledWith("reorder_folders", { p_ids: ["b", "a"] });
    expect(WEB_SCREEN).toContain('supabase.rpc("reorder_folders", { p_ids: ids })');
    expect(await saveOrder({ rpc: async () => ({ data: null, error: { message: "x" } }) } as never, ["a"])).toBe(false);
  });
  it("a refusal says the web's words and puts the shelf back from the server", () => {
    expect(WEB_SCREEN).toContain(`toast("${ORDER_FAILED}", "error")`);
    const fn = LIBRARY.slice(LIBRARY.indexOf("const reorder = async"), LIBRARY.indexOf("const fileSelection"));
    expect(fn).toMatch(/setFolders\(\(all\) => applyOrder\(all, ids\)\);\s*if \(!\(await saveOrder\(supabase as never, ids\)\)\) \{\s*setFailed\(ORDER_FAILED\);\s*void refreshFolders\(\);/);
  });
});

describe("the touch", () => {
  it("a tap before the hold opens the playlist; after it, letting go drops the tile", () => {
    const rel = SHELF.slice(SHELF.indexOf("release: (id) => {"), SHELF.indexOf("terminate: () => {"));
    expect(rel).toMatch(/if \(hold\.current\) \{\s*cancelHold\(\);\s*router\.push\(\{ pathname: "\/collections\/\[collectionId\]", params: \{ collectionId: id \} \}\);\s*return;\s*\}\s*drop\(\);/);
  });
  it("the drop saves only a changed order", () => {
    const drop = SHELF.slice(SHELF.indexOf("function drop()"), SHELF.indexOf("function cancelHold()"));
    expect(drop).toMatch(/if \(orderChanged\(d\.from, d\.order\)\) onReorder\(d\.order\);/);
    expect(drop).toMatch(/onLift\(false\);/);
  });
  it("while arranging a touch lifts at once; otherwise only after the hold", () => {
    const grant = SHELF.slice(SHELF.indexOf("grant: (id, e) => {"), SHELF.indexOf("move: (g) => {"));
    expect(grant).toMatch(/if \(arranging\) \{\s*lift\(id, local, order\);\s*return;\s*\}/);
    expect(grant).toMatch(/\}, HOLD_MS\),/);
  });
  it("moving past the slop before the hold gives the touch back to the scroll", () => {
    expect(SHELF).toMatch(/if \(brokeHold\(\{ x: 0, y: 0 \}, \{ x: g\.dx, y: g\.dy \}\)\) cancelHold\(\);/);
    expect(SHELF).toMatch(/onPanResponderTerminationRequest: \(\) => handlers\.current\?\.canLetGo\(\) \?\? true/);
    expect(SHELF).toMatch(/canLetGo: \(\) => !drag\.current/);
  });
  it("the list holds still while a tile is up", () => {
    expect(SHELF).toMatch(/onLift\(true\);/);
    expect(LIBRARY).toMatch(/scrollEnabled=\{!shelfLifted\}/);
    expect(LIBRARY).toMatch(/onLift=\{setShelfLifted\}/);
    expect(LIBRARY).toMatch(/onReorder=\{\(ids\) => void reorder\(ids\)\}/);
  });
  it("Done puts the grid down; Everything waits while arranging", () => {
    expect(SHELF).toMatch(/\{arranging && \(\s*<Pressable accessibilityRole="button" onPress=\{\(\) => setArranging\(false\)\} style=\{styles\.done\}>\s*<Text style=\{styles\.doneText\}>Done<\/Text>/);
    expect(WEB).toMatch(/onClick=\{\(\) => setArranging\(false\)\}[\s\S]*?Done/);
    expect(SHELF).toMatch(/onPress=\{onOpenAll\} disabled=\{arranging\}/);
  });
  it("the rock respects reduce motion, as the web's motion-reduce rule", () => {
    expect(CSS).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.animate-folder-wiggle \{\s*animation: none;/);
    expect(SHELF).toMatch(/if \(!arranging \|\| still\) return;/);
  });
});
