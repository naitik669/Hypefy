import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { counted, marked, newerShots, olderShots, orderSlides, reelSlides, slideKey } from "../apps/mobile/src/shots/reel";
import type { Shot } from "../apps/mobile/src/shots/load";

/**
 * Where the phone's reel runs out (25 Dec 2026): it stopped dead on the last
 * Shot, where the website says you are caught up, offers it again and looks
 * for new ones. The logic is driven; the cards' words are compared with the
 * website's own, comments stripped.
 */
function code(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}
const CARD = code("apps/mobile/src/shots/EndCard.tsx");
const WEB = code("src/components/shots/ShotsEndCard.tsx");
const REEL = code("apps/mobile/app/(tabs)/shots.tsx");

const shot = (id: string, day = 1, more: Partial<Shot> = {}) =>
  ({ id, created_at: `2026-12-${String(day).padStart(2, "0")}T00:00:00Z`, hype_count: 0, repost_count: 0, ...more }) as Shot;
const seen = (...ids: string[]) => ({ ids: new Set(ids), day: 1 });

function db(answer: { data: unknown[] | null; error: unknown }) {
  const asked: [string, unknown, unknown?][] = [];
  const q = new Proxy({}, {
    get: (_t, op: string) => (...args: unknown[]) => {
      asked.push([op, args[0], args[1]]);
      return op === "limit" ? Promise.resolve(answer) : q;
    },
  }) as never;
  return { asked, client: { from: () => q } as never };
}

describe("the slides", () => {
  it("the caught-up card sits just above the first watched Shot, and the end card last", () => {
    const order = orderSlides([shot("old"), shot("new")], seen("old"), 0);
    expect(order.items.map((s) => s.id)).toEqual(["new", "old"]);
    expect(reelSlides(order.items, { caughtUpBefore: order.caughtUpBefore, ends: true }).map(slideKey)).toEqual(["new", "caught-up", "old", "end"]);
  });
  it("no end is claimed while there may be more, nor on an empty reel", () => {
    expect(reelSlides([shot("a")], { caughtUpBefore: null, ends: false }).map(slideKey)).toEqual(["a"]);
    expect(reelSlides([], { caughtUpBefore: null, ends: true })).toEqual([]);
  });
  it("a later page goes at the foot, never in above the Shot on screen", () => {
    const held = [shot("new"), shot("old"), shot("later", 1, { _later: true })];
    expect(orderSlides(held, seen("old"), 0).items.map((s) => s.id)).toEqual(["new", "old", "later"]);
  });
  it("Watch again holds everything, with no caught-up card", () => {
    const again = orderSlides([shot("a"), shot("b"), shot("c", 1, { _later: true })], seen("a"), 1);
    expect(again.items.map((s) => s.id).sort()).toEqual(["a", "b", "c"]);
    expect(again.caughtUpBefore).toBeNull();
  });
});

describe("older and newer Shots", () => {
  it("asks from the oldest held, whatever order they are in", async () => {
    const { asked, client } = db({ data: [], error: null });
    expect(await olderShots(client, [shot("a", 9), shot("b", 3), shot("c", 5)])).toEqual({ shots: [], from: "2026-12-03T00:00:00Z", last: true });
    expect(asked).toContainEqual(["lt", "created_at", "2026-12-03T00:00:00Z"]);
    expect(asked).toContainEqual(["is", "removed_at", null]);
  });
  it("a full page is not the end, even when every Shot in it is held", async () => {
    const page = Array.from({ length: 10 }, (_, i) => shot(`s${i}`));
    expect(await olderShots(db({ data: page, error: null }).client, page)).toEqual({ shots: [], from: "2026-12-01T00:00:00Z", last: false });
  });
  it("a refused page throws, so it never reads as the end", async () => {
    await expect(olderShots(db({ data: null, error: { message: "denied" } }).client, [shot("a")])).rejects.toThrow(/denied/);
    await expect(newerShots(db({ data: null, error: { message: "denied" } }).client, [shot("a")])).rejects.toThrow(/denied/);
  });
  it("asks for anything after the newest held", async () => {
    const { asked, client } = db({ data: [shot("z", 20), shot("a", 9)], error: null });
    expect((await newerShots(client, [shot("b", 3), shot("a", 9)])).map((s) => s.id)).toEqual(["z"]);
    expect(asked).toContainEqual(["gt", "created_at", "2026-12-09T00:00:00Z"]);
  });
  it("a failed check never says there is nothing new", () => {
    const body = REEL.slice(REEL.indexOf("const checkForNew"), REEL.indexOf("if (error) {"));
    expect(body.slice(body.indexOf("} catch {"))).not.toMatch(/setCheck\("none"\)/);
    expect(body).toMatch(/say\("Couldn't check for new Shots\. Try again\.", "error"\)/);
  });
  it("new ones arrive with what you have done to them", () => {
    expect(REEL).toMatch(/await withMarks\(await newerShots\(/);
    expect(REEL).toMatch(/const more = await withMarks\(page\.shots\);/);
  });
});

describe("a hype outlives its card", () => {
  it("the mark goes in and out, and nothing is redrawn when it was already so", () => {
    const set = new Set(["a"]);
    expect(marked(set, "a", true)).toBe(set);
    expect([...marked(set, "b", true)]).toEqual(["a", "b"]);
    expect([...marked(set, "a", false)]).toEqual([]);
    expect([...set]).toEqual(["a"]);
  });
  it("so does the count", () => {
    const list = [shot("a"), shot("b")];
    expect(counted(list, "a", { hype_count: 0 })).toBe(list);
    expect(counted(list, "gone", { hype_count: 4 })).toBe(list);
    expect(counted(list, "b", { hype_count: 4 }).map((s) => s.hype_count)).toEqual([0, 4]);
  });
  it("the card tells the screen once the answer is in", () => {
    expect(REEL).toMatch(/if \(!hype\.pending\) onHyped\(shot\.id, hype\.state\.hyped, hype\.state\.count\);/);
    expect(REEL).toMatch(/if \(!rehypePending\) onRehyped\(shot\.id, rehyped, rehypeCount\);/);
    expect(REEL).toMatch(/if \(!savePending\) onSaved\(shot\.id, saved\);/);
    expect(REEL).toMatch(/onHyped=\{keepHype\}\s*onRehyped=\{keepRehype\}\s*onSaved=\{keepSave\}/);
  });
});

describe("the cards say what the website's say", () => {
  it("word for word", () => {
    const web = WEB.replace(/&rsquo;|\\u2019/g, "’").replace(/\\u2014/g, "—").replace(/&middot;/g, "·");
    for (const words of [
      "You’re all caught up",
      "No new Shots since you last looked.",
      "That new Shot watched.",
      "is 1 Shot",
      "from before.",
      "Make a Shot",
      "Find people",
      "Nothing new yet",
      "Check for new Shots",
      "That’s the only Shot",
      "That’s every Shot",
      "The reel is short — add one of yours.",
      "Start it over below, or check for new ones.",
      "watched before",
      "Watch again",
      "Keep watching Shots you have seen before",
      "Watch the reel again from the top",
    ]) {
      expect(web, `web: ${words}`).toContain(words);
      expect(CARD, `phone: ${words}`).toContain(words);
    }
  });
  it("and the empty reel's", () => {
    const page = code("src/app/(app)/shots/page.tsx");
    for (const words of ["The reel is empty", "Short videos, big energy. Fire the first Shot.", "Add Shot"]) {
      expect(page).toContain(words);
      expect(CARD).toContain(words);
    }
  });
  it("a Shot opened from a link opens on that Shot, with no cards", () => {
    expect(REEL).toMatch(/const remember = !start;/);
    expect(REEL).toMatch(/if \(!remember \|\| !seen\) return \{ items: startAt\(shots, start\), caughtUpBefore: null \};/);
    expect(REEL).toMatch(/ends: remember && noMore/);
  });
});
