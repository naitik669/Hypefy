// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

/**
 * Library on a desktop (his pick LB3, 16 Dec): what you saved fills the page
 * four across, and the playlists sit in a panel down the right. Phones keep
 * the playlists above a three-across grid.
 */

const wide = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/wide-shots", () => ({ useWideShots: () => wide.value }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, back() {}, refresh() {} }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => () => {} }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async () => ({ data: [], error: null }) }) }));
vi.mock("@/components/saved/FolderShelf", () => ({ FolderShelf: () => createElement("div", { "data-shelf": "" }) }));
vi.mock("@/components/saved/PlaylistInvites", () => ({ PlaylistInvites: () => createElement("div", { "data-invites": "" }) }));
vi.mock("@/components/saved/SavedGrid", () => ({
  SavedGrid: ({ wide: w }: { wide?: boolean }) => createElement("div", { "data-grid": w ? "wide" : "phone" }),
}));

const item = {
  kind: "post", id: "p1", savedAt: "2026-12-01T00:00:00Z", thumb: null, caption: "hi", aspect: 1,
} as never;

let root: Root | undefined;
let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver ??= class {
    observe() {}
    disconnect() {}
  };
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(() => {
  act(() => root?.unmount());
  host.remove();
});

async function render(isWide: boolean) {
  wide.value = isWide;
  const { SavedScreen } = await import("@/components/saved/SavedScreen");
  root = createRoot(host);
  await act(async () =>
    root!.render(
      createElement(SavedScreen, {
        userId: "me", initialPosts: [item], initialShots: [], initialFolders: [], initialSounds: [],
        initialInvites: [], totalSaved: 1, pageSize: 60,
      } as never),
    ),
  );
}

describe("Library's layout", () => {
  it("on a wide window: the playlists move into the panel on the right, the grid goes four across", async () => {
    await render(true);
    const panel = document.body.querySelector("[data-library-panel]")!;
    expect(panel).not.toBeNull();
    expect(host.querySelector("[data-library-panel]")).toBeNull();
    expect(panel.querySelector("[data-shelf]")).not.toBeNull();
    expect(panel.querySelector("[data-invites]")).not.toBeNull();
    expect(host.querySelector("[data-shelf]")).toBeNull();
    expect(host.querySelector("[data-grid]")?.getAttribute("data-grid")).toBe("wide");
  });

  it("on a phone: no panel, the playlists above the grid as before", async () => {
    await render(false);
    expect(document.body.querySelector("[data-library-panel]")).toBeNull();
    expect(host.querySelector("[data-shelf]")).not.toBeNull();
    expect(host.querySelector("[data-grid]")?.getAttribute("data-grid")).toBe("phone");
  });
});

describe("the grid and the page around it", () => {
  it("is four across on a desktop, the phone's three otherwise", () => {
    const grid = readFileSync("src/components/saved/SavedGrid.tsx", "utf8");
    expect(grid).toContain(`className={wide ? "grid grid-cols-4 gap-3 px-1" : "grid grid-cols-3 gap-1 px-1"}`);
  });
  it("narrows the page to the space between the rail and the panel, with a mouse", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const block = css.slice(css.indexOf("Library on the desktop"), css.indexOf("The full-screen screens"));
    expect(block).toMatch(/@media \(min-width: 1024px\) and \(pointer: fine\) \{\s*:root:has\(\[data-sidenav-rail\]\):has\(\[data-library-panel\]\) \{\s*--col-shift: calc\(\(var\(--sidenav-w\) - var\(--library-panel-w\)\) \/ 2\);/);
    expect(block).toMatch(/:root:has\(\[data-library-panel\]\) \[data-desktop-page\] \{[^}]*position: fixed;[^}]*left: var\(--sidenav-w\);[^}]*right: var\(--library-panel-w\);[^}]*overflow-y: auto;/);
  });
});
