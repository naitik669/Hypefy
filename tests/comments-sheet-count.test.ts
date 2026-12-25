import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

/**
 * The number at the top of the comments moves with them (25 Dec 2026). It was
 * read once when the sheet opened, so sending or deleting one left
 * "Comments · 2" over three comments, and the same on the card's badge.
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
vi.mock("@/components/feed/HeldCommentMenu", () => ({
  HeldCommentMenu: ({ actions }: { actions: { label: string; run: () => void }[] }) =>
    createElement("menu", null, actions.map((a) => createElement("button", { key: a.label, onClick: a.run }, a.label))),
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

describe("the count at the top of the comments, and on the card", () => {
  it("goes up when you send one, even one that cannot be read back", async () => {
    expect([title(), badge]).toEqual(["Comments · 2", 2]);
    await say("three");
    expect([title(), badge]).toEqual(["Comments · 3", 3]);
    live.readBack = false;
    await say("four");
    expect([title(), badge]).toEqual(["Comments · 4", 4]);
  });

  it("goes down when you delete one, and stays down once it is gone", async () => {
    await deleteFirst();
    expect([title(), badge]).toEqual(["Comments · 1", 1]);
    await act(async () => void (await vi.advanceTimersByTimeAsync(6000)));
    expect([title(), badge]).toEqual(["Comments · 1", 1]);
  });

  it("comes back with Undo, and on the card even after the sheet has closed", async () => {
    await deleteFirst();
    await draw(false);
    await act(async () => live.toast!.onClick());
    expect(badge).toBe(2);
    await draw();
    expect(title()).toBe("Comments · 2");
  });

  it("comes back when the delete is refused", async () => {
    live.deletes = false;
    await deleteFirst();
    await act(async () => void (await vi.advanceTimersByTimeAsync(6000)));
    expect([title(), badge]).toEqual(["Comments · 2", 2]);
  });
});
