// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { InterestCard } from "@/components/notifications/InterestCard";

/**
 * The Spotlight question at the top of Activity (design C, Naitik, 2 Dec
 * 2026): an ordinary row for the example, then "Want these when friends add
 * pages?" with two squircle answers. It had a full-width lime Interested
 * pill, which made a settings question the loudest thing on the screen.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const actor = { display_name: "Aman", username: "aman.exe", avatar_hue: 200, avatar_url: null };
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function draw(props: Partial<Parameters<typeof InterestCard>[0]> = {}) {
  const onAnswer = vi.fn();
  const onUndo = vi.fn();
  act(() =>
    root.render(
      createElement(InterestCard, {
        actor,
        href: "/messages/spotlight?page=aman",
        ago: "2h",
        answered: null,
        onAnswer,
        onUndo,
        ...props,
      }),
    ),
  );
  const button = (label: string) =>
    [...host.querySelectorAll("button")].find((b) => b.textContent === label) ?? null;
  return { onAnswer, onUndo, button };
}

describe("Spotlight interest card", () => {
  it("shows the example as a row that opens the page, with the time", () => {
    draw();
    const link = host.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/messages/spotlight?page=aman");
    expect(link.querySelector("p")!.textContent).toBe("aman.exe added a page to their Spotlight 2h");
    expect(host.textContent).toContain("Want these when friends add pages?");
  });

  it("Yes answers interested and No thanks answers not interested", () => {
    const { onAnswer, button } = draw();
    act(() => button("Yes, notify me")!.click());
    expect(onAnswer).toHaveBeenLastCalledWith(true);
    act(() => button("No thanks")!.click());
    expect(onAnswer).toHaveBeenLastCalledWith(false);
    expect(onAnswer).toHaveBeenCalledTimes(2);
  });

  it("the answers are squircles in grey, and nothing on the ask is lime or a pill", () => {
    const { button } = draw();
    for (const label of ["Yes, notify me", "No thanks"]) {
      const cls = button(label)!.className.split(/\s+/);
      expect(cls, label).toContain("rounded-[10px]");
      expect(cls, label).toContain("h-8");
    }
    expect(button("Yes, notify me")!.className.split(/\s+/)).toContain("bg-white/10");
    // Every element on the ask, not just the buttons: no accent colour, no pill.
    for (const el of host.querySelectorAll("*")) {
      const cls = (el.getAttribute("class") ?? "").split(/\s+/);
      expect(cls.filter((c) => /(^|:)(bg|text|border|ring)-accent/.test(c)), el.outerHTML.slice(0, 80)).toEqual([]);
      expect(cls, el.outerHTML.slice(0, 80)).not.toContain("rounded-full");
    }
  });

  it("after an answer it says what changed, and Undo undoes", () => {
    const { onUndo, button } = draw({ answered: "no" });
    expect(host.textContent).toContain("Spotlight pages hidden. Change it in Tune.");
    expect(button("Yes, notify me")).toBeNull();
    act(() => button("Undo")!.click());
    expect(onUndo).toHaveBeenCalledTimes(1);
  });
});
