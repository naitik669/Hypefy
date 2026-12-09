// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement, act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * The upload tray is gone by the time "Post shared" appears.
 *
 * Measured 9 Dec 2026 in a real browser against the production build: for
 * 0.7s after a post was written, the toast "Post shared" sat on top of a
 * tray that still read "Sharing your post…" with a live Cancel button. The
 * post was already public, so Cancel offered to stop something that had
 * finished. The provider held the bar at 100% and cleared it on a timer.
 *
 * Driven, not read: the real UploadProvider and UploadStatus run a text post
 * through a fake database, and the test looks at the page 200ms after
 * starting: past the end of the run, well short of the old 700ms timer.
 */

const seen = vi.hoisted(() => ({ atToast: [] as string[] }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("@/components/ui/ToastProvider", () => ({
  useToast: () => (msg: string) => {
    seen.atToast.push(msg);
  },
}));
vi.mock("@/lib/pending-upload", () => ({
  keepPending: async () => {},
  clearPending: async () => {},
  readPending: async () => null,
}));
vi.mock("@/lib/supabase/client", () => {
  const chain = () => {
    const c: Record<string, unknown> = {};
    for (const k of ["insert", "select", "eq", "upsert", "update", "delete"]) c[k] = () => c;
    c.single = async () => ({ data: { id: "p1" }, error: null });
    c.then = (r: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(r);
    return c;
  };
  return {
    createClient: () => ({
      from: chain,
      rpc: async () => ({ data: null, error: null }),
      auth: { getSession: async () => ({ data: { session: null } }) },
      storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
    }),
  };
});

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  seen.atToast = [];
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("after a post is shared", () => {
  it("the upload tray, and its Cancel, are gone when the toast appears", async () => {
    const { UploadProvider, useUpload } = await import("@/components/upload/UploadProvider");
    const { UploadStatus } = await import("@/components/upload/UploadStatus");

    let start: (() => void) | null = null;
    function Starter() {
      const { uploadPost } = useUpload();
      start = () =>
        uploadPost({
          userId: "me",
          files: [],
          caption: "hello",
          body: null,
          hashtags: [],
          mentions: [],
        });
      return null;
    }

    await act(async () => {
      root.render(
        createElement(
          UploadProvider,
          // Children go as arguments; the cast only satisfies the props type.
          { userId: "me" } as ComponentProps<typeof UploadProvider>,
          createElement(Starter),
          createElement(UploadStatus),
        ),
      );
    });
    await act(async () => {
      start!();
      // Long enough for the whole fake run, short of the old 700ms timer.
      await new Promise((r) => setTimeout(r, 200));
    });

    expect(seen.atToast).toEqual(["Post shared"]);
    expect(host.querySelector('[data-upload-row="running"]')).toBeNull();
  });
});
