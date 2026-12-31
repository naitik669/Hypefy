// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * "Since last night", run (30 Dec 2026): the Shows row is always at the top
 * of the feed, and the slim line comes and goes over it as you read — in a
 * page, not in a diagram.
 *
 * 31 Dec: the row itself used to be taken away with the line, so a day with
 * nothing new had no Shows on Home at all, which is what Naitik saw on his
 * phone. The row stays; only the line moves.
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
const line = () => host.querySelector("[data-night-line]");
const row = () => host.querySelector("[data-shows-row]");

describe("the row, in a page", () => {
  it("is the Shows at the top, with no line over them", async () => {
    await open();
    expect(night()).toBe("open");
    expect(row()).not.toBeNull();
    expect(line()).toBeNull();
  });

  it("scrolling past them leaves a line that says how many are new", async () => {
    await open();
    await scrollTo(120);
    expect(night()).toBe("folded");
    expect(line()).not.toBeNull();
    expect(host.textContent).toContain("3 new since last night");
    expect(host.textContent).toContain("See");
  });

  it("the line leaves the screen while you read on", async () => {
    await open();
    await scrollTo(120);
    await scrollTo(600);
    expect(night()).toBe("away");
    expect(line()).toBeNull();
  });

  it("and comes back the moment you scroll up", async () => {
    await open();
    await scrollTo(120);
    await scrollTo(600);
    await scrollTo(560);
    expect(night()).toBe("folded");
    expect(line()).not.toBeNull();
  });

  it("nothing underneath it ever moves, because it is drawn over the feed", async () => {
    await open();
    await scrollTo(120);
    await scrollTo(600);
    await scrollTo(560);
    expect(scrolled).toEqual([]);
  });

  it("closing it ends the line: scrolling back up does not bring it back", async () => {
    await open();
    await scrollTo(120);
    const close = [...host.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Close");
    await act(async () => close!.click());
    expect(line()).toBeNull();
    await scrollTo(0);
    expect(line()).toBeNull();
  });

  it("the Shows themselves stay through all of it, new prints or not", async () => {
    // The defect Naitik found: with nothing new, Home had no Shows at all.
    await open(0);
    expect(row()).not.toBeNull();
    expect(line()).toBeNull();
    await open();
    await scrollTo(120);
    expect(row()).not.toBeNull();
    await scrollTo(600);
    expect(row()).not.toBeNull();
  });
});
