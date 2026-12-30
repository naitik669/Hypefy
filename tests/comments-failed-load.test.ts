// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

/**
 * A post whose comments did not load (30 Dec 2026, from the Home audit).
 *
 * The sheet said "Comments · 0" and "Quiet so far. Drop the first take." on
 * a refused read — a claim about the post, made out of a fact about the
 * network. The harness is tests/comment-hold-run's, with the read failing.
 */
const live = vi.hoisted(() => ({ fails: true, rows: [] as unknown[] }));
vi.mock("@/lib/supabase/client", () => {
  const db = {
    rpc: async () => ({ data: null, error: null }),
    from: () => {
      let head = false;
      const q: Record<string, unknown> = {};
      for (const m of ["is", "order", "limit", "gt", "in", "eq"]) q[m] = () => q;
      q.select = (_c: string, o?: { head?: boolean }) => ((head = !!o?.head), q);
      const got = () => {
        if (live.fails) return { data: null, count: null, error: { message: "network" } };
        if (head) return { count: live.rows.length, data: null, error: null };
        return { data: [...live.rows], error: null };
      };
      q.then = (ok: (v: unknown) => void) => Promise.resolve(got()).then(ok);
      q.single = async () => ({ data: null, error: null });
      q.maybeSingle = async () => ({ data: null, error: null });
      return q;
    },
  };
  return { createClient: () => db };
});
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => () => {} }));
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
const draw = () =>
  act(async () =>
    root.render(
      createElement(CommentsSheet, {
        open: true,
        onClose() {},
        postId: "p1",
        postOwnerId: "them",
        currentUserId: "me",
        onCountChange: (n: number) => (badge = n),
      }),
    ),
  );
const title = () => host.querySelector("h1")!.textContent;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  live.fails = true;
  live.rows = [{ id: "a", user_id: "them", body: "hello", created_at: "2026-12-24T10:00:00Z", profiles: { username: "them" } }];
  badge = null;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await draw();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("when the comments cannot be read", () => {
  it("says so, rather than that the post has none", () => {
    expect(host.textContent).toContain("The comments did not load");
    expect(host.textContent).not.toContain("Quiet so far");
  });

  it("and shows no count, which would be a claim about the post", () => {
    expect(title()).toBe("Comments");
    expect(title()).not.toContain("0");
  });

  it("the card's own badge is not told nought either", () => {
    expect(badge).toBe(null);
  });

  it("Try again reads it again, and the comments arrive", async () => {
    live.fails = false;
    const retry = host.querySelector<HTMLButtonElement>("[data-comments-retry]")!;
    await act(async () => retry.click());
    expect(host.textContent).toContain("hello");
    expect(host.textContent).not.toContain("The comments did not load");
    expect(title()).toBe("Comments · 1");
  });

  it("a post that really has none still says it is quiet", async () => {
    live.fails = false;
    live.rows = [];
    const retry = host.querySelector<HTMLButtonElement>("[data-comments-retry]")!;
    await act(async () => retry.click());
    expect(host.textContent).toContain("Quiet so far");
    expect(title()).toBe("Comments · 0");
  });
});
