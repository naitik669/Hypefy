import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

/**
 * Holding a comment and leaving one, run (30 Dec 2026): the held comment
 * lifts exactly where it stands with its options against it, and the one you
 * just left arrives washed in lime.
 *
 * The harness is tests/comments-sheet-count's, with the real held menu.
 */
type Row = { id: string; user_id: string; body: string; created_at: string; profiles: { username: string } };
const live = vi.hoisted(() => ({
  rows: [] as unknown[],
  readBack: true,
  deletes: true as boolean,
  toast: null as null | { label: string; onClick: () => void },
}));
vi.mock("@/lib/supabase/client", () => {
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === "delete_comment") return live.deletes ? { data: true, error: null } : { data: null, error: { message: "no" } };
      const row = { id: `n${live.rows.length}`, user_id: "me", body: args.p_body, created_at: "2026-12-25T10:00:00Z", profiles: { username: "me" } };
      live.rows.push(row);
      return { data: row.id, error: null };
    },
    from: (table: string) => {
      let head = false;
      let one: string | null = null;
      const q: Record<string, unknown> = {};
      for (const m of ["is", "order", "limit", "gt", "in"]) q[m] = () => q;
      q.select = (_c: string, o?: { head?: boolean }) => ((head = !!o?.head), q);
      q.eq = (c: string, v: string) => (c === "id" && (one = v), q);
      const got = () => {
        if (table !== "comments") return { data: [], error: null };
        if (head) return { count: live.rows.length, data: null, error: null };
        return { data: [...live.rows], error: null };
      };
      q.then = (ok: (v: unknown) => void) => Promise.resolve(got()).then(ok);
      q.single = async () => ({ data: live.readBack ? live.rows.find((r) => (r as Row).id === one) : null, error: null });
      q.maybeSingle = async () => ({ data: null, error: null });
      return q;
    },
  };
  return { createClient: () => db };
});
vi.mock("@/components/ui/ToastProvider", () => ({
  useToast: () => (_t: string, _k?: string, action?: { label: string; onClick: () => void }) => void (action && (live.toast = action)),
}));
vi.mock("@/components/ui/BottomSheet", () => ({
  BottomSheet: ({ open, title, children, footer }: { open: boolean; title: string; children: ReactNode; footer: ReactNode }) =>
    open ? createElement("div", null, createElement("h1", null, title), children, footer) : null,
}));
const none = vi.hoisted(() => () => null);
vi.mock("@/components/feed/ShareSheet", () => ({ ShareSheet: none }));
vi.mock("@/components/ui/ReportSheet", () => ({ ReportSheet: none }));
vi.mock("@/components/messages/GifPicker", () => ({ GifPicker: none }));
vi.mock("@/lib/media-release-client", () => ({ releaseMedia: async () => {} }));

const { CommentsSheet } = await import("@/components/feed/CommentsSheet");

let root: Root;
let host: HTMLElement;
let badge: number | null;
const draw = (open = true) =>
  act(async () =>
    root.render(createElement(CommentsSheet, { open, onClose() {}, postId: "p1", postOwnerId: "me", currentUserId: "me", onCountChange: (n: number) => (badge = n) })),
  );
const title = () => host.querySelector("h1")!.textContent;
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === text || b.getAttribute("aria-label") === text)!;

async function say(text: string) {
  const input = host.querySelector<HTMLInputElement>("input:not([type=file])")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
}
async function deleteFirst() {
  await act(async () => button("Comment options").click());
  await act(async () => button("Delete").click());
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  live.rows = ["a", "b"].map((id) => ({ id, user_id: "me", body: id, created_at: `2026-12-24T10:00:0${id === "a" ? 0 : 1}Z`, profiles: { username: "me" } }));
  live.readBack = live.deletes = true;
  live.toast = null;
  badge = null;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await draw();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("holding a comment, run", () => {
  /** jsdom lays nothing out, so the row is given the box a phone would give it. */
  function place(el: Element, box: { left: number; top: number; width: number; height: number }) {
    el.getBoundingClientRect = () =>
      ({ ...box, right: box.left + box.width, bottom: box.top + box.height, x: box.left, y: box.top, toJSON: () => "" }) as DOMRect;
  }
  const held = () => document.querySelector("[data-held-comment]") as HTMLElement | null;
  const menu = () => document.querySelector("[data-held-menu]") as HTMLElement | null;

  it("lifts over the comment it is about, not into the middle of the screen", async () => {
    const row = [...host.querySelectorAll("div")].find((d) => d.className.startsWith("flex gap-3"))!;
    place(row, { left: 16, top: 300, width: 358, height: 72 });
    await act(async () => button("Comment options").click());

    expect(held()).toBeTruthy();
    // 6px proud of the row, in the row's own place.
    expect(held()!.style.left).toBe("10px");
    expect(held()!.style.top).toBe("294px");
    expect(held()!.style.width).toBe("370px");
    expect(held()!.textContent).toContain("a");
    // Its options sit under it, not over it.
    expect(parseFloat(menu()!.style.top)).toBeGreaterThan(294 + 84);
  });

  it("keeps Delete in a card of its own", async () => {
    await act(async () => button("Comment options").click());
    const cards = [...menu()!.children] as HTMLElement[];
    expect(cards).toHaveLength(2);
    expect(cards[0].textContent).not.toContain("Delete");
    expect(cards[1].textContent).toBe("Delete");
    expect(cards[1].className).toContain("bg-[#3a1d1d]");
  });
});

describe("the comment you just left", () => {
  const washed = () => [...host.querySelectorAll("div")].filter((d) => d.className.includes("animate-comment-melt"));

  it("arrives washed in lime, and only the newest one is", async () => {
    expect(washed()).toHaveLength(0);
    await say("three");
    expect(washed()).toHaveLength(1);
    expect(washed()[0].textContent).toContain("three");
    await say("four");
    const now = washed();
    expect(now).toHaveLength(1);
    expect(now[0].textContent).toContain("four");
  });

  it("is not washed when it could not be read back", async () => {
    live.readBack = false;
    await say("five");
    expect(washed()).toHaveLength(0);
  });
});
