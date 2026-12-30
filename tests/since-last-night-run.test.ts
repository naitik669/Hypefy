// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * "Since last night", run (30 Dec 2026): the row folds into the line as you
 * read past it, leaves the screen while you read on, and comes back the
 * moment you scroll up — in a page, not in a diagram.
 */
vi.mock("@/components/home/ShowsRow", () => ({
  ShowsRow: () => createElement("div", { "data-shows-row": true }),
  readSeenShows: () => new Set<string>(),
}));
vi.mock("@/components/ui/Avatar", () => ({ Avatar: () => createElement("i") }));
vi.mock("lucide-react", () => ({ X: () => createElement("i") }));

const show = (id: string) => ({ id, name: id, hue: 200, seen: false, latestId: `l-${id}` });

let root: Root;
let host: HTMLDivElement;
const scrolled: number[] = [];

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  scrolled.length = 0;
  Object.defineProperty(window, "scrollY", { configurable: true, writable: true, value: 0 });
  window.scrollBy = ((opts: { top: number }) => void scrolled.push(opts.top)) as typeof window.scrollBy;
  window.scrollTo = (() => {}) as typeof window.scrollTo;
  // jsdom has no rAF timing to wait on; run the callback at once.
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
    fn(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function open(count = 3) {
  const { SinceLastNight } = await import("@/components/home/SinceLastNight");
  await act(async () =>
    root.render(
      createElement(SinceLastNight, {
        shows: Array.from({ length: count }, (_, i) => show(`s${i}`)),
        viewerId: "me",
      }),
    ),
  );
}

async function scrollTo(y: number) {
  (window as unknown as { scrollY: number }).scrollY = y;
  await act(async () => void window.dispatchEvent(new Event("scroll")));
}

const night = () => host.querySelector("[data-night]")?.getAttribute("data-night") ?? null;

describe("the row, in a page", () => {
  it("is the Shows at the top", async () => {
    await open();
    expect(night()).toBe("open");
    expect(host.querySelector("[data-shows-row]")).not.toBeNull();
  });

  it("folds into a line that says how many are new", async () => {
    await open();
    await scrollTo(120);
    expect(night()).toBe("folded");
    expect(host.querySelector("[data-shows-row]")).toBeNull();
    expect(host.textContent).toContain("3 new since last night");
    expect(host.textContent).toContain("See");
  });

  it("leaves the screen while you read on, and the feed is held still", async () => {
    await open();
    await scrollTo(120);
    await scrollTo(600);
    expect(night()).toBe(null);
    expect(scrolled).toContain(-60);
  });

  it("comes back the moment you scroll up, and the feed is held still again", async () => {
    await open();
    await scrollTo(120);
    await scrollTo(600);
    await scrollTo(560);
    expect(night()).toBe("folded");
    expect(scrolled.at(-1)).toBe(60);
  });

  it("closing it ends it: scrolling back up does not bring it back", async () => {
    await open();
    await scrollTo(120);
    const close = [...host.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Close");
    await act(async () => close!.click());
    expect(night()).toBe(null);
    await scrollTo(0);
    expect(night()).toBe(null);
  });

  it("nothing new is nothing at all, even at the top", async () => {
    await open(0);
    expect(night()).toBe(null);
  });
});
