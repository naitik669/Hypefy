// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Two verified badges on one page (30 Dec 2026, from the Home audit).
 *
 * Every badge shared one gradient id, which held only while the card
 * carrying the first definition was being drawn. The feed skips off-screen
 * cards, so later badges referred to a definition that was no longer drawn
 * and showed as a blank gap. A tester saw it on the second and third
 * verified posts.
 */
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("the Verified Spark badge", () => {
  it("gives every badge on the page its own gradient", async () => {
    const { VerifiedStar } = await import("@/components/ui/VerifiedStar");
    await act(async () =>
      root.render(createElement("div", null, createElement(VerifiedStar), createElement(VerifiedStar), createElement(VerifiedStar))),
    );
    const ids = [...host.querySelectorAll("linearGradient")].map((g) => g.id);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size, "two badges share a gradient id").toBe(3);
  });

  it("and each fill points at its own, so losing one cannot blank the rest", async () => {
    const { VerifiedStar } = await import("@/components/ui/VerifiedStar");
    await act(async () => root.render(createElement("div", null, createElement(VerifiedStar), createElement(VerifiedStar))));
    for (const svg of host.querySelectorAll("svg")) {
      const id = svg.querySelector("linearGradient")!.id;
      expect(svg.querySelector("path")!.getAttribute("fill")).toBe(`url(#${id})`);
    }
  });
});
