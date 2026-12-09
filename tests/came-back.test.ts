// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";

/**
 * Back reopens the item you left; any other arrival starts fresh.
 *
 * Measured 9 Dec 2026 in a browser against the production build: Back to
 * Shots from a creator's profile opened a different Shot. These drive the
 * module through real popstate events in jsdom.
 */

function memStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

beforeEach(() => {
  vi.resetModules();
  vi.useRealTimers();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
});

async function fresh() {
  return await import("@/lib/came-back");
}

/** Leave /shots for a profile, then press Back. */
function goThereAndBack(to: string) {
  history.pushState(null, "", to);
  history.back();
}

describe("reachedByBack", () => {
  it("only for the address the Back landed on, and only for a while", async () => {
    const { reachedByBack, BACK_WINDOW_MS } = await fresh();
    const pop = { href: "/shots", at: 1000 };
    expect(reachedByBack(pop, "/shots", 1000)).toBe(true);
    expect(reachedByBack(pop, "/shots", 1000 + BACK_WINDOW_MS)).toBe(true);
    expect(reachedByBack(pop, "/shots", 1001 + BACK_WINDOW_MS)).toBe(false);
    expect(reachedByBack(pop, "/home", 1000)).toBe(false);
    expect(reachedByBack(null, "/shots", 1000)).toBe(false);
  });
});

describe("markPlace / placeAt", () => {
  it("keeps one id per address and forgets on null", async () => {
    const { markPlace, placeAt } = await fresh();
    const s = memStore();
    markPlace(s, "/shots", "a");
    markPlace(s, "/home", "b");
    markPlace(s, "/shots", "c");
    expect(placeAt(s, "/shots")).toBe("c");
    expect(placeAt(s, "/home")).toBe("b");
    markPlace(s, "/home", null);
    expect(placeAt(s, "/home")).toBeNull();
  });

  it("keeps only the newest 40 addresses", async () => {
    const { markPlace, placeAt } = await fresh();
    const s = memStore();
    for (let i = 0; i < 45; i++) markPlace(s, `/u/p${i}`, `id${i}`);
    expect(placeAt(s, "/u/p0")).toBeNull();
    expect(placeAt(s, "/u/p4")).toBeNull();
    expect(placeAt(s, "/u/p5")).toBe("id5");
    expect(placeAt(s, "/u/p44")).toBe("id44");
  });

  it("reads junk as nothing remembered", async () => {
    const { placeAt } = await fresh();
    const s = memStore();
    s.setItem("hypefy:came-back", "not json");
    expect(placeAt(s, "/shots")).toBeNull();
  });
});

describe("resumeHere", () => {
  it("returns the remembered id after a Back to that address", async () => {
    history.replaceState(null, "", "/shots");
    const { rememberHere, resumeHere } = await fresh();
    rememberHere("shot-4");
    goThereAndBack("/u/person1");
    await new Promise((r) => setTimeout(r, 20));
    expect(location.pathname).toBe("/shots");
    expect(resumeHere()).toBe("shot-4");
  });

  it("returns null when the page was reached any other way", async () => {
    history.replaceState(null, "", "/shots");
    const { rememberHere, resumeHere } = await fresh();
    rememberHere("shot-4");
    history.pushState(null, "", "/u/person1");
    history.pushState(null, "", "/shots"); // a tap on the Shots tab, not Back
    expect(resumeHere()).toBeNull();
  });

  it("answers twice the same for one mount, then the Back is spent", async () => {
    history.replaceState(null, "", "/shots");
    const { rememberHere, resumeHere } = await fresh();
    rememberHere("shot-4");
    goThereAndBack("/u/person1");
    await new Promise((r) => setTimeout(r, 20));
    expect(resumeHere()).toBe("shot-4");
    expect(resumeHere()).toBe("shot-4"); // Strict Mode's second run
    const real = Date.now;
    Date.now = () => real() + 2000;
    try {
      expect(resumeHere()).toBeNull();
    } finally {
      Date.now = real;
    }
  });
});
