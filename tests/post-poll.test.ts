// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { moveVote, pollLeaders, pollPercents, pollRevealed } from "@hypefy/core/post-poll";

/**
 * The poll under a post (direction B, "Ballot card", 1 Dec 2026).
 *
 * The counting rules are driven directly. The component is rendered in jsdom
 * against a fake Supabase, because its promises are about what a viewer sees
 * after a tap: no counts before voting, counts after, a failed save said out
 * loud rather than silently rolled back, a failed read not shown as "0 votes".
 * Only the animation is read as source, since jsdom does not run transitions.
 */

// Mutation check, 1 Dec 2026: 17 mutants, 15 killed. The two survivors:
// - moveVote's `from === to` early return. Removing it is an equivalent
//   mutant (+1 and -1 on the same option cancel), so there is nothing for a
//   test to catch; the guard only saves an array walk.
// - `isOwn` in vote()'s own guard. UNPROVEN: on your own poll the buttons are
//   disabled (that guarantee is tested and its mutant is killed), so the
//   handler can't be reached from the DOM to show the inner check works.

describe("post poll arithmetic", () => {
  it("percentages always add up to exactly 100", () => {
    expect(pollPercents([1, 1, 1])).toEqual([34, 33, 33]);
    expect(pollPercents([1, 1, 1]).reduce((a, b) => a + b, 0)).toBe(100);
    // Rounding each on its own gives 13 + 38 + 50 = 101 here; the tied
    // remainder goes to the earlier option.
    expect(pollPercents([1, 3, 4])).toEqual([13, 37, 50]);
    expect(pollPercents([2, 1])).toEqual([67, 33]);
    expect(pollPercents([41, 27, 18, 9])).toEqual([43, 28, 19, 10]);
  });

  it("no votes is all zeros, and junk counts are treated as none", () => {
    expect(pollPercents([0, 0, 0])).toEqual([0, 0, 0]);
    expect(pollPercents([Number.NaN, -3, 2])).toEqual([0, 0, 100]);
  });

  it("the leader is the most votes, every one of them on a tie, nobody at 0-0", () => {
    expect([...pollLeaders([3, 9, 2])]).toEqual([1]);
    expect([...pollLeaders([5, 2, 5])]).toEqual([0, 2]);
    expect([...pollLeaders([0, 0])]).toEqual([]);
  });

  it("moving a vote adds to the new choice and takes from the old", () => {
    expect(moveVote([3, 2, 1], null, 2)).toEqual([3, 2, 2]);
    expect(moveVote([3, 2, 1], 0, 1)).toEqual([2, 3, 1]);
    expect(moveVote([3, 2, 1], 1, 1)).toEqual([3, 2, 1]);
    // A tally that never counted your old vote does not go negative.
    expect(moveVote([0, 4], 0, 1)).toEqual([0, 5]);
  });

  it("counts show on your own poll, or after you vote, and not before", () => {
    expect(pollRevealed(true, null)).toBe(true);
    expect(pollRevealed(false, 0)).toBe(true);
    expect(pollRevealed(false, null)).toBe(false);
  });
});

// ── The component, against a fake Supabase ─────────────────────────────────

const db = vi.hoisted(() => ({
  tally: [] as { option_idx: number; votes: number }[],
  tallyError: null as null | { message: string },
  mine: null as null | { option_idx: number },
  upsertError: null as null | { message: string },
  upserts: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    rpc: async () => ({ data: db.tallyError ? null : db.tally, error: db.tallyError }),
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: db.mine, error: null }) }) }),
      upsert: async (row: Record<string, unknown>) => {
        db.upserts.push(row);
        return { error: db.upsertError };
      },
    }),
  }),
}));
vi.mock("@/lib/haptics", () => ({ haptics: { select() {} } }));

const { PollBlock } = await import("@/components/feed/PollBlock");

let root: Root | undefined;
let host: HTMLDivElement;

beforeEach(() => {
  Object.assign(db, { tally: [], tallyError: null, mine: null, upsertError: null, upserts: [] });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host.remove();
});

async function mount(isOwn = false) {
  root = createRoot(host);
  await act(async () => {
    root!.render(
      createElement(PollBlock, {
        postId: "p1",
        poll: { options: ["Neon frames", "Holo nameplates", "Pixel decos"] },
        currentUserId: "me",
        isOwn,
      }),
    );
  });
  // Let the reads resolve and the count-up frames run.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 1500));
  });
}

const options = () => [...host.querySelectorAll("button")];
const text = () => host.textContent ?? "";

async function tap(i: number) {
  await act(async () => {
    options()[i].click();
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 1500));
  });
}

describe("PollBlock", () => {
  it("before you vote: the words, no counts, no percentages, no leader", async () => {
    db.tally = [{ option_idx: 0, votes: 4 }, { option_idx: 1, votes: 1 }];
    await mount();
    expect(options()).toHaveLength(3);
    expect(text()).toContain("3 options");
    expect(text()).toContain("Tap to vote");
    expect(text()).not.toMatch(/\d+%/);
    expect(text()).not.toContain("votes");
    expect(text()).not.toContain("Top");
  });

  it("after you vote: your vote is saved, counts appear, the leader is tagged", async () => {
    db.tally = [{ option_idx: 0, votes: 4 }, { option_idx: 1, votes: 1 }];
    await mount();
    await tap(1);
    expect(db.upserts).toEqual([{ post_id: "p1", voter_id: "me", option_idx: 1 }]);
    expect(text()).toContain("6 votes");
    // 4, 2, 0 of 6.
    expect(options().map((b) => b.textContent?.match(/(\d+)%/)?.[1])).toEqual(["67", "33", "0"]);
    expect(options()[1].getAttribute("aria-pressed")).toBe("true");
    expect(options().map((b) => b.textContent?.includes("Top"))).toEqual([true, false, false]);
    expect(text()).toContain("Tap another to change");
  });

  it("a failed save puts the poll back and says so", async () => {
    db.tally = [{ option_idx: 0, votes: 4 }];
    db.upsertError = { message: "nope" };
    await mount();
    await tap(2);
    expect(text()).toContain("Couldn't save your vote");
    expect(text()).not.toMatch(/\d+%/);
    expect(options()[2].getAttribute("aria-pressed")).toBe("false");
  });

  it("a failed read says so instead of showing an empty poll", async () => {
    db.tallyError = { message: "down" };
    db.mine = { option_idx: 0 };
    await mount();
    expect(text()).toContain("Couldn't load this poll");
    expect(text()).not.toContain("0 votes");
    expect(options().every((b) => b.disabled)).toBe(true);
  });

  it("your own poll shows results straight away and cannot be voted on", async () => {
    db.tally = [{ option_idx: 2, votes: 3 }];
    await mount(true);
    expect(text()).toContain("3 votes");
    expect(text()).toContain("Your poll");
    expect(options().every((b) => b.disabled)).toBe(true);
    await tap(0);
    expect(db.upserts).toEqual([]);
  });

  it("a vote you already have is not sent again", async () => {
    db.mine = { option_idx: 1 };
    db.tally = [{ option_idx: 1, votes: 1 }];
    await mount();
    expect(text()).toContain("1 vote");
    await tap(1);
    expect(db.upserts).toEqual([]);
  });
});

// ── The animation, read as source (jsdom runs no transitions) ──────────────

describe("PollBlock animation", () => {
  const src = readFileSync("src/components/feed/PollBlock.tsx", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .replace(/^import .*$/gm, "");

  it("bars start at zero and grow on the next frame, staggered", () => {
    expect(src).toMatch(/width:\s*`\$\{grown \? pcts\[i\] : 0\}%`/);
    expect(src).toMatch(/requestAnimationFrame\(\(\) => setGrown\(true\)\)/);
    expect(src).toMatch(/transitionDelay:\s*`\$\{i \* STAGGER_MS\}ms`/);
    expect(src).toMatch(/const STAGGER_MS = [1-9]\d*;/);
  });

  it("the fill and the count respect reduced motion", () => {
    expect(src).toMatch(/transition-\[width\][^"`]*motion-reduce:transition-none/);
    expect(src).toMatch(/const k = reduce \? 1 :/);
  });
});
