// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withReplyName, withoutReplyName } from "@hypefy/core/reply-text";

/**
 * Starting or cancelling a reply used to wipe the words already typed
 * (30 Dec 2026, from the Shots audit). The rule is driven, then the website's
 * own box is; the phone's is read as text, as it needs a device to run.
 */
vi.mock("@/lib/supabase/client", () => {
  const rows = ["tara", "bo"].map((u, i) => ({ id: u, user_id: u, body: `hello from ${u}`, created_at: `2026-12-24T1${i}:00:00Z`, profiles: { username: u } }));
  const db = {
    rpc: async () => ({ data: null, error: null }),
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "is", "order", "limit", "gt", "in", "eq"]) q[m] = () => q;
      q.then = (ok: (v: unknown) => void) => Promise.resolve({ data: rows, count: 2, error: null }).then(ok);
      q.single = q.maybeSingle = async () => ({ data: null, error: null });
      return q;
    },
  };
  return { createClient: () => db };
});
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => () => {} }));
vi.mock("@/components/ui/BottomSheet", () => ({
  BottomSheet: ({ open, children, footer }: { open: boolean; children: ReactNode; footer: ReactNode }) => (open ? createElement("div", null, children, footer) : null),
}));
const none = vi.hoisted(() => () => null);
vi.mock("@/components/feed/ShareSheet", () => ({ ShareSheet: none }));
vi.mock("@/components/ui/ReportSheet", () => ({ ReportSheet: none }));
vi.mock("@/components/messages/GifPicker", () => ({ GifPicker: none }));
vi.mock("@/lib/media-release-client", () => ({ releaseMedia: async () => {} }));
const { CommentsSheet } = await import("@/components/feed/CommentsSheet");

describe("the name goes on and comes off around your words", () => {
  it("on", () => {
    expect(withReplyName("", "tara")).toBe("@tara ");
    expect(withReplyName("so good", "tara")).toBe("@tara so good");
    expect(withReplyName("@tara so good", "tara", "tara")).toBe("@tara so good");
  });
  it("moved to someone else", () => expect(withReplyName("@tara so good", "bo", "tara")).toBe("@bo so good"));
  it("off", () => {
    expect(withoutReplyName("@tara so good", "tara")).toBe("so good");
    expect(withoutReplyName("@tara", "tara")).toBe("");
    expect(withoutReplyName("so good", "tara")).toBe("so good");
    expect(withoutReplyName("@tarama so good", "tara")).toBe("@tarama so good");
  });
});

describe("the website's comment box", () => {
  let root: Root;
  let host: HTMLElement;
  const box = () => host.querySelector<HTMLInputElement>('input:not([type="file"])')!;
  const click = (text: string, nth = 0) =>
    act(async () => [...host.querySelectorAll("button")].filter((b) => b.textContent?.trim() === text)[nth].click());
  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(createElement(CommentsSheet, { open: true, onClose() {}, postId: "p1", postOwnerId: "them", currentUserId: "me", onCountChange() {} } as never)));
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box(), "so good");
      box().dispatchEvent(new Event("input", { bubbles: true }));
    });
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  it("keeps what was typed when a reply starts, moves and is dropped", async () => {
    await click("Reply");
    expect(box().value).toMatch(/^@(tara|bo) so good$/);
    const first = box().value;
    await click("Reply", 1);
    expect(box().value).toMatch(/^@(tara|bo) so good$/);
    expect(box().value).not.toBe(first);
    await click("×");
    expect(box().value).toBe("so good");
  });
});

it("the phone's box uses the same rule both ways", () => {
  const src = readFileSync("apps/mobile/src/comments/CommentsView.tsx", "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  expect(src).toMatch(/if \(replyTo\) \{\s*setText\(\(t\) => withReplyName\(t, replyTo\.username, named\)\);/);
  expect(src).toMatch(/onCancelReply\(\);\s*setText\(\(t\) => withoutReplyName\(t, replyTo\.username\)\);/);
});
