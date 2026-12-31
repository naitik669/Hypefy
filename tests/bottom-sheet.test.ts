// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * The sheet every overlay in the app arrives in. It is held, not flicked: it
 * follows the finger, a short pull springs back, a long one takes it one step
 * down, and a pull up makes it taller when there is more to read.
 */

vi.mock("@/lib/useFocusTrap", () => ({ useFocusTrap: () => ({ current: null }) }));

let root: Root;
let host: HTMLDivElement;
const onClose = vi.fn();

/** `pinned` is what the comments sheet puts above its title: the post's card. */
async function render(open = true, pinned?: ReactNode) {
  const { BottomSheet } = await import("@/components/ui/BottomSheet");
  await act(async () =>
    root.render(
      createElement(BottomSheet, {
        open,
        onClose,
        title: "Comments",
        pinned,
        children: createElement("p", null, "a thread"),
      }),
    ),
  );
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  onClose.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await render();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

const sheet = () => document.querySelector("[data-sheet]") as HTMLElement | null;
const handle = () => document.querySelector("[data-sheet-handle]") as HTMLElement;
const body = () => sheet()!.lastElementChild as HTMLElement;

function touch(el: Element, type: string, y: number) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  const points = type === "touchend" ? [] : [{ clientX: 100, clientY: y }];
  Object.defineProperty(e, "touches", { value: points });
  Object.defineProperty(e, "changedTouches", { value: [{ clientX: 100, clientY: y }] });
  return act(async () => void el.dispatchEvent(e));
}

/** A drag of `dy`, slow enough that distance rather than speed decides it. */
async function drag(el: Element, dy: number) {
  await touch(el, "touchstart", 300);
  for (let i = 1; i <= 4; i++) await touch(el, "touchmove", 300 + (dy * i) / 4);
  // Held before letting go: a quick release would be read as a throw, which
  // has its own rule.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 450));
  });
  await touch(el, "touchend", 300 + dy);
}

/** Give the body something to scroll, which jsdom will not do on its own. */
function makeScrollable(scrollTop = 0) {
  const b = body();
  Object.defineProperty(b, "scrollHeight", { value: 2000, configurable: true });
  Object.defineProperty(b, "clientHeight", { value: 500, configurable: true });
  Object.defineProperty(b, "scrollTop", { value: scrollTop, writable: true, configurable: true });
}

describe("a bottom sheet", () => {
  it("follows the finger down", async () => {
    await touch(handle(), "touchstart", 300);
    await touch(handle(), "touchmove", 340);
    expect(sheet()!.style.transform).toBe("translate3d(0,40px,0)");
    await touch(handle(), "touchmove", 380);
    expect(sheet()!.style.transform).toBe("translate3d(0,80px,0)");
  });

  it("springs back from a short pull, and is still there", async () => {
    await drag(handle(), 50);
    expect(onClose).not.toHaveBeenCalled();
    expect(sheet()!.style.transform).toBe("translate3d(0,0,0)");
  });

  it("closes when the pull is long enough", async () => {
    await drag(handle(), 140);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("grows when pulled up, if there is more to read", async () => {
    makeScrollable();
    expect(sheet()!.style.maxHeight).toBe("85dvh");
    await drag(handle(), -70);
    expect(sheet()!.style.maxHeight).toBe("95dvh");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("comes back to its resting height before it closes", async () => {
    makeScrollable();
    await drag(handle(), -70);
    expect(sheet()!.dataset.expanded).toBe("");

    // One drag down is one step: back to resting height, still open.
    await drag(handle(), 140);
    expect(onClose).not.toHaveBeenCalled();
    expect(sheet()!.style.maxHeight).toBe("85dvh");

    // The next one closes it.
    await drag(handle(), 140);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("leaves a pull in the middle of a scrolled thread to the scroll", async () => {
    makeScrollable(300);
    await drag(body(), 140);
    expect(onClose).not.toHaveBeenCalled();
    expect(sheet()!.style.transform).not.toContain("140");
  });

  it("can be pulled from the thread itself when it is at the top", async () => {
    makeScrollable(0);
    await drag(body(), 140);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("leaves a drag on a wheel inside it to the wheel", async () => {
    // The birthday picker: a body with nothing to scroll, holding drums that do.
    const drums = document.createElement("div");
    drums.setAttribute("data-sheet-no-drag", "");
    const drum = document.createElement("div");
    drums.appendChild(drum);
    body().appendChild(drums);
    await drag(drum, 140);
    await drag(drum, -140);
    expect(onClose).not.toHaveBeenCalled();
    expect(sheet()!.style.transform).not.toContain("140");
  });

  it("stays on screen while it leaves, then goes", async () => {
    await render(false);
    // Still mounted, on its way out.
    expect(sheet()).toBeTruthy();
    expect(sheet()!.style.transform).toBe("translate3d(0,100%,0)");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 260));
    });
    expect(sheet()).toBeNull();
  });
});

/**
 * A composer belongs to the sheet, not to the end of its contents. Sticky
 * inside the scroller left it a safe-area's height off the floor with the
 * thread running through the gap underneath — which is what you saw through
 * the row you were typing into.
 */
describe("a sheet with a footer", () => {
  beforeEach(async () => {
    const { BottomSheet } = await import("@/components/ui/BottomSheet");
    await act(async () =>
      root.render(
        createElement(BottomSheet, {
          open: true,
          onClose,
          title: "Comments",
          footer: createElement("input", { placeholder: "Add a comment..." }),
          children: createElement("p", null, "a thread"),
        }),
      ),
    );
  });

  it("sits under the scrolling part, not inside it", () => {
    const footer = document.querySelector("[data-sheet-footer]") as HTMLElement;
    expect(footer).toBeTruthy();
    expect(footer.querySelector("input")).toBeTruthy();
    // A sibling of the scroller: nothing can pass behind it.
    const scroller = footer.previousElementSibling as HTMLElement;
    expect(scroller.className).toContain("overflow-y-auto");
    expect(scroller.contains(footer)).toBe(false);
    expect(footer.className).not.toContain("sticky");
  });

  it("owns the floor, and the phone's own inset with it", () => {
    const footer = document.querySelector("[data-sheet-footer]") as HTMLElement;
    const scroller = footer.previousElementSibling as HTMLElement;
    expect(footer.className).toContain("pb-[calc(var(--sab)+10px)]");
    // Which the scrolling part above it therefore must not also pay for.
    expect(scroller.className).not.toContain("var(--sab)");
    expect(footer.className).toContain("bg-elevated");
  });
});

describe("a sheet with something pinned at its top", () => {
  beforeEach(async () => {
    await render(true, createElement("div", { "data-card": "" }, "the post"));
  });

  /*
   * 31 Dec: Naitik redrew layout B with the post's card first, under the
   * grip, and the count beneath it. Order, not position: the card is laid
   * out, never floated, so nothing it sits above can be covered.
   */
  it("puts it under the grip and above the title", () => {
    const head = handle();
    const kids = Array.from(head.children);
    const grip = kids.findIndex((el) => el.hasAttribute("data-sheet-grip"));
    const card = kids.findIndex((el) => el.hasAttribute("data-card"));
    const title = kids.findIndex((el) => el.querySelector("h2"));
    expect(grip).toBeGreaterThanOrEqual(0);
    expect(card).toBe(grip + 1);
    expect(title).toBe(card + 1);
  });

  it("leaves the thread below both of them", () => {
    const card = document.querySelector("[data-card]") as HTMLElement;
    const scroller = document.querySelector(".overflow-y-auto") as HTMLElement;
    expect(scroller.textContent).toContain("a thread");
    expect(scroller.contains(card)).toBe(false);
    expect(card.compareDocumentPosition(scroller) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("can be taken hold of, because the head is what drags the sheet", () => {
    const card = document.querySelector("[data-card]") as HTMLElement;
    expect(handle().contains(card)).toBe(true);
  });
});

/**
 * A thread is something you settle into, so it has two places to rest: half
 * the screen, and the top of it. A sheet that opened at the height of its
 * three comments and again at the height of its thirty is a different
 * surface every time you tap.
 */
describe("what it tells whatever is behind it", () => {
  /**
   * 30 Dec 2026: as well as where its top edge is, a sheet can report how
   * far through the pull it is, as a number from 1 to 0. Only a number can
   * be multiplied in a calc(), and that is what lets the post above the
   * comments change shape with the drag rather than only move.
   */
  async function reporting() {
    const { BottomSheet } = await import("@/components/ui/BottomSheet");
    await act(async () =>
      root.render(
        // eslint-disable-next-line react/no-children-prop -- no JSX in a .ts test.
        createElement(BottomSheet, {
          open: true,
          onClose,
          size: "half",
          title: "Comments",
          reportTop: "--t",
          reportProgress: "--p",
          children: createElement("p", null, "a thread"),
        }),
      ),
    );
    Object.defineProperty(sheet()!, "offsetHeight", { value: window.innerHeight * 0.5, configurable: true });
  }
  const said = (name: string) => document.documentElement.style.getPropertyValue(name);

  it("says where it rests, and that it is resting", async () => {
    await reporting();
    await drag(handle(), 0);
    expect(said("--t")).toBe(`${window.innerHeight * 0.5}px`);
    expect(said("--p")).toBe("1.000");
  });

  it("counts down to nothing as it is pulled to the top", async () => {
    await reporting();
    await touch(handle(), "touchstart", 300);
    await touch(handle(), "touchmove", 200);
    // A hundred pixels of a 337px travel: most of the way still to go.
    const part = Number(said("--p"));
    expect(part).toBeGreaterThan(0.6);
    expect(part).toBeLessThan(0.8);
    await touch(handle(), "touchend", 200);
  });

  it("takes both properties away when it goes, so nothing keeps making room", async () => {
    await reporting();
    await act(async () => root.render(createElement("i", null)));
    expect(said("--t")).toBe("");
    expect(said("--p")).toBe("");
  });
});

describe("a sheet you read in", () => {
  async function half() {
    const { BottomSheet } = await import("@/components/ui/BottomSheet");
    await act(async () =>
      root.render(
        createElement(BottomSheet, {
          open: true,
          onClose,
          size: "half",
          title: "Comments",
          children: createElement("p", null, "a thread"),
        }),
      ),
    );
    // jsdom lays nothing out; give the sheet the height it would have.
    Object.defineProperty(sheet()!, "offsetHeight", { value: 406, configurable: true });
  }

  // Sized in pixels once it is up, so the drag and the render agree to the
  // pixel; jsdom's window is 768 tall.
  const px = (fraction: number) => `${window.innerHeight * fraction}px`;

  it("opens at half the screen, whatever is in it", async () => {
    await half();
    expect(sheet()!.style.height).toBe(px(0.5));
    expect(sheet()!.style.maxHeight).toBe("");
  });

  it("goes to the top when taken most of the way there", async () => {
    await half();
    await drag(handle(), -250);
    expect(sheet()!.style.height).toBe(px(0.94));
  });

  it("goes to the top on a flick, however short", async () => {
    await half();
    // No pause before letting go: a flick is an instruction, not a distance.
    await touch(handle(), "touchstart", 300);
    for (let i = 1; i <= 4; i++) await touch(handle(), "touchmove", 300 - i * 15);
    await touch(handle(), "touchend", 240);
    expect(sheet()!.style.height).toBe(px(0.94));
  });

  it("comes back to where it rests when the pull up is a small one", async () => {
    await half();
    // It follows the finger the whole way — it used to give 48px and then
    // stop dead, which is what "stuck" was — and settles back on release.
    await touch(handle(), "touchstart", 300);
    await touch(handle(), "touchmove", 260);
    expect(sheet()!.style.height).toBe(`${window.innerHeight * 0.5 + 40}px`);
    await touch(handle(), "touchend", 260);
    expect(sheet()!.style.height).toBe(px(0.5));
  });

  it("takes a real pull to send away — a quarter of the screen", async () => {
    await half();
    // jsdom's window is 768 tall, so the threshold is 192: half the sheet's
    // own height, capped at a quarter of the screen.
    await drag(handle(), 150);
    expect(onClose).not.toHaveBeenCalled();
    await drag(handle(), 220);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps the backdrop steady while it moves", async () => {
    await half();
    const veil = sheet()!.parentElement as HTMLElement;
    await touch(handle(), "touchstart", 300);
    await touch(handle(), "touchmove", 420);
    // Dimming by the pixel made the whole screen flicker under the thumb.
    expect(veil.style.opacity).not.toBe("");
    expect(Number(veil.style.opacity)).toBe(1);
  });
});
