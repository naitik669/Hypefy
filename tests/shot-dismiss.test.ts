// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  activeAfterDrop,
  dismissShot,
  slideOf,
  withoutDismissed,
  type DismissDeps,
} from "@/lib/shot-dismiss";
import { unhideContent, QUIET_COPY } from "@/lib/feed-quiet";

/**
 * "Not interested" on a Shot takes it off the feed at once and offers Undo
 * (Naitik, 3 Dec 2026). The order of steps is a module that takes its
 * dependencies as arguments, so it is driven here, not read.
 */

/** A schedule that holds the commit until the test lets it go. */
function heldSchedule() {
  let commit: (() => Promise<void>) | null = null;
  let cancelled = false;
  return {
    schedule: (c: () => Promise<void>) => {
      commit = c;
      return () => {
        cancelled = true;
      };
    },
    /** The undo window closes. */
    fire: async () => {
      if (!cancelled && commit) await commit();
    },
    /** Flushed regardless, as on pagehide, before Undo arrives. */
    flush: async () => {
      if (commit) await commit();
    },
    get cancelled() {
      return cancelled;
    },
  };
}

function setup(hideOk = true, unhideOk = true) {
  const held = heldSchedule();
  let undo: (() => void) | null = null;
  const d = {
    drop: vi.fn(),
    restore: vi.fn(),
    hide: vi.fn(async () => hideOk),
    unhide: vi.fn(async () => unhideOk),
    schedule: held.schedule,
    offerUndo: vi.fn((u: () => void) => {
      undo = u;
    }),
    failed: vi.fn(),
  } satisfies DismissDeps;
  dismissShot(d);
  return { d, held, undo: () => undo!() };
}

describe("Not interested on a Shot", () => {
  it("takes it off the feed at once and offers Undo, before anything is written", () => {
    const { d } = setup();
    expect(d.drop).toHaveBeenCalledTimes(1);
    expect(d.offerUndo).toHaveBeenCalledTimes(1);
    expect(d.hide).not.toHaveBeenCalled();
    expect(d.restore).not.toHaveBeenCalled();
  });

  it("writes the hide when the undo window closes", async () => {
    const { d, held } = setup();
    await held.fire();
    expect(d.hide).toHaveBeenCalledTimes(1);
    expect(d.failed).not.toHaveBeenCalled();
    expect(d.restore).not.toHaveBeenCalled();
  });

  it("Undo puts it back and the hide is never written", async () => {
    const { d, held, undo } = setup();
    undo();
    expect(d.restore).toHaveBeenCalledTimes(1);
    expect(held.cancelled).toBe(true);
    await held.fire();
    expect(d.hide).not.toHaveBeenCalled();
    expect(d.unhide).not.toHaveBeenCalled();
  });

  it("Undo after the write went out takes the written hide back", async () => {
    const { d, held, undo } = setup();
    await held.flush();
    expect(d.hide).toHaveBeenCalledTimes(1);
    undo();
    await Promise.resolve();
    await Promise.resolve();
    expect(d.restore).toHaveBeenCalledTimes(1);
    expect(d.unhide).toHaveBeenCalledTimes(1);
  });

  it("a guard against a commit that runs after Undo anyway", async () => {
    const { d, held, undo } = setup();
    undo();
    await held.flush();
    expect(d.hide).not.toHaveBeenCalled();
  });

  it("Undo pressed twice restores once", () => {
    const { d, undo } = setup();
    undo();
    undo();
    expect(d.restore).toHaveBeenCalledTimes(1);
  });

  it("a hide that could not be saved says so and leaves the Shot off this visit", async () => {
    const { d, held } = setup(false);
    await held.fire();
    expect(d.failed).toHaveBeenCalledTimes(1);
    expect(d.restore).not.toHaveBeenCalled();
  });
});

describe("where the feed stands", () => {
  it("drops the dismissed and keeps the order", () => {
    const xs = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(withoutDismissed(xs, new Set(["b"])).map((x) => x.id)).toEqual(["a", "c"]);
    expect(withoutDismissed(xs, new Set())).toBe(xs);
  });

  it("stays put when a slide follows, and steps back from the last one", () => {
    expect(activeAfterDrop(2, 6)).toBe(2);
    expect(activeAfterDrop(4, 6)).toBe(4);
    expect(activeAfterDrop(5, 6)).toBe(4);
    expect(activeAfterDrop(0, 1)).toBe(0);
  });

  it("finds a restored Shot's slide among ads and cards", () => {
    const slides = [
      { kind: "post", post: { id: "a" } },
      { kind: "ad" },
      { kind: "caught-up" },
      { kind: "post", post: { id: "b" } },
    ];
    expect(slideOf(slides, "b")).toBe(3);
    expect(slideOf(slides, "z")).toBe(-1);
  });
});

describe("taking a written hide back", () => {
  function db(result: { data: unknown; error: unknown }) {
    const calls: [string, ...unknown[]][] = [];
    const q = {
      delete: () => (calls.push(["delete"]), q),
      eq: (c: string, v: unknown) => (calls.push(["eq", c, v]), q),
      select: (c: string) => (calls.push(["select", c]), Promise.resolve(result)),
    };
    return { from: (t: string) => (calls.push(["from", t]), q), rpc: vi.fn(), calls };
  }

  it("deletes exactly this person's row for this Shot", async () => {
    const d = db({ data: [{ content_id: "s1" }], error: null });
    expect(await unhideContent(d as never, "me", "shot", "s1")).toBe(true);
    expect(d.calls).toEqual([
      ["from", "hidden_content"],
      ["delete"],
      ["eq", "user_id", "me"],
      ["eq", "kind", "shot"],
      ["eq", "content_id", "s1"],
      ["select", "content_id"],
    ]);
  });

  it("a delete that matched nothing is not a success", async () => {
    expect(await unhideContent(db({ data: [], error: null }) as never, "me", "shot", "s1")).toBe(false);
    expect(await unhideContent(db({ data: null, error: { message: "no" } }) as never, "me", "shot", "s1")).toBe(
      false,
    );
  });
});

describe("the reel is wired to it", () => {
  const strip = (s: string) =>
    s
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/^import .*$/gm, "");
  const src = strip(readFileSync("src/components/shots/ReelsFeed.tsx", "utf8"));
  const body = src.slice(src.indexOf("function notInterested()"), src.indexOf("async function muteAuthor"));

  it("Not interested runs dismissShot with the real steps, and no page refresh", () => {
    expect(body).toContain("dismissShot({");
    expect(body).toContain("drop: () => onDrop(id)");
    expect(body).toContain("restore: () => onRestore(id)");
    expect(body).toContain('hide: () => hideContent(supabase, "shot", id)');
    expect(body).toContain('unhideContent(supabase, currentUserId, "shot", id)');
    expect(body).toContain("schedule: (commit) => scheduleUndoable(commit)");
    expect(body).toMatch(/showToast\(QUIET_COPY\.shotRemoved, "plain", \{\s*label: "Undo"[\s\S]*onClick: undo/);
    expect(body).not.toContain("refresh()");
  });

  it("the feed filters what was dismissed before splicing ads in", () => {
    expect(src).toContain("const shown = useMemo(() => withoutDismissed(order.items, dismissed)");
    expect(src).toContain("const items = useMemo(() => spliceFeed(shown, NO_SHOTS, ads)");
  });

  it("each Shot is handed the feed's drop and restore", () => {
    expect(src).toMatch(/<ReelCard[\s\S]*?onDrop=\{dropShot\}\s*onRestore=\{restoreShot\}/);
    expect(src).toContain("setActiveIdx((i) => activeAfterDrop(i, slides.length))");
  });

  it("Undo goes back to the restored Shot", () => {
    expect(src).toMatch(/if \(refocus\) \{\s*const at = slideOf\(slides, refocus\);[\s\S]{0,80}setActiveIdx\(at\)/);
  });

  it("says what happened in words", () => {
    expect(QUIET_COPY.shotRemoved).toBe("Removed from your feed");
  });
});
