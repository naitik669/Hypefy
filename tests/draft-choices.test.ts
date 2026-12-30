// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { CreationDraft } from "@/lib/creation-drafts";

/**
 * A draft keeps what was chosen, not only the clip.
 *
 * Run through the real creator and the real details page: the fault was in
 * the gap between them. The page held who can watch, the creator kept the
 * draft, and neither told the other, so a Shot for Hype buddies came back
 * out of drafts set to Everyone and was posted to all of Hypefy.
 */

const overlay = vi.hoisted(() => ({ back: () => {} }));
const toasts = vi.hoisted(() => [] as string[]);
const shelf = vi.hoisted(() => ({ kept: [] as CreationDraft[] }));
const sent = vi.hoisted(() => [] as Record<string, unknown>[]);
const WORDS = vi.hoisted(() => [{ id: "w1", type: "text", x: 0.5, y: 0.4, scale: 1, rotation: 0, look: 0, payload: { text: "hello" } }]);
const EDIT = vi.hoisted(() => ({ duration: 20, trim: { start: 2, end: 14 }, coverTime: 5 }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {} }) }));
vi.mock("@/lib/safe-back", () => ({ safeBack: () => {} }));
vi.mock("@/lib/haptics", () => ({ haptics: { tap() {}, select() {}, success() {} } }));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => (msg: string) => void toasts.push(msg) }));
vi.mock("@/lib/overlay-stack", () => ({
  useOverlayBackButton: (open: boolean, onClose: () => void) => { if (open) overlay.back = onClose; },
}));
vi.mock("@/lib/useCamera", () => ({
  useCamera: () => ({ streamRef: { current: null }, videoRef: { current: null }, ready: false, error: null, retry() {}, flip() {}, capturePhoto: async () => null, isLandscape: false, mirrored: false }),
}));
vi.mock("@/lib/useVideoRecorder", () => ({ useVideoRecorder: () => ({ unsupported: false, recording: false, progress: 0, start() {}, stop() {} }) }));
vi.mock("@/lib/video-poster", async (orig) => ({ ...(await orig<object>()), capturePoster: async () => null }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ from: () => ({ select: () => ({ limit: async () => ({ data: [], error: null }) }) }) }),
}));
vi.mock("@/components/upload/UploadProvider", () => ({ useUpload: () => ({ uploadShot: (a: Record<string, unknown>) => void sent.push(a) }) }));
vi.mock("@/components/post/TopicSuggestions", () => ({ TopicSuggestions: () => null }));
vi.mock("@/components/shots/ShotLayers", () => ({ ShotLayers: () => null }));
vi.mock("@/components/ui/MentionHashtagPicker", () => ({
  SuggestionDropdown: () => null,
  applySuggestion: () => ({ newValue: "", newCursor: 0 }),
  useMentionHashtag: () => ({ suggestions: [], reset() {} }),
}));
vi.mock("@/lib/creation-drafts", () => ({
  MAX_DRAFTS: 5,
  listDrafts: async () => [...shelf.kept],
  saveDraft: async (d: CreationDraft) => {
    shelf.kept = [d, ...shelf.kept.filter((k) => k.id !== d.id)];
    return "saved";
  },
  deleteDraft: async () => {},
}));
vi.mock("@/components/create/ShotEditor", () => ({
  ShotEditor: (p: { onNext: (e: unknown) => void; onLayers?: (l: unknown[]) => void; onClipVolume?: (v: number) => void }) =>
    createElement(
      "div",
      null,
      createElement("button", { onClick: () => { p.onLayers?.(WORDS); p.onClipVolume?.(0.8); } }, "arrange"),
      createElement("button", { onClick: () => p.onNext(EDIT) }, "next"),
    ),
}));

let root: Root;
let host: HTMLDivElement;

async function open() {
  const { CreateScreen } = await import("@/components/create/CreateScreen");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(CreateScreen, { userId: "me" })));
  // The editor is loaded when reached, so it needs a turn of its own.
  await settle();
}
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
async function close() {
  await act(async () => root.unmount());
  host.remove();
}
const button = (words: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(words) || b.getAttribute("aria-label")?.startsWith(words));
async function press(words: string) {
  const b = button(words);
  if (!b) throw new Error(`no button "${words}" in: ${document.body.textContent}`);
  await act(async () => b.click());
  await settle();
}
async function choose() {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [new File(["x"], "clip.mp4", { type: "video/mp4" })] });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
  await settle();
}
async function saveAsDraft() {
  await act(async () => overlay.back()); // details, back to the editor
  await act(async () => overlay.back()); // the editor asks
  await press("Save");
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.URL.createObjectURL ??= () => "blob:x";
  globalThis.URL.revokeObjectURL ??= () => {};
  shelf.kept = [];
  sent.length = 0;
  toasts.length = 0;
});
afterEach(close);

describe("a draft keeps what was chosen", () => {
  it("who can watch, comments, More settings, the words on the clip and its volume", async () => {
    await open();
    await choose();
    await press("arrange");
    await press("next");
    await press("Hype buddies");
    await press("Comments");
    await press("More settings");
    await press("Hide hype count");
    await press("Done");
    await saveAsDraft();
    expect(shelf.kept).toHaveLength(1);

    // Another visit, nothing left in memory.
    await close();
    await open();
    await press("Continue draft");
    expect(button("Hype buddies")?.getAttribute("aria-pressed")).toBe("true");
    await press("Post Shot");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      audience: "hypers",
      commentsOff: true,
      settings: { hideHypeCount: true, hideShareCount: false, allowRehype: true },
      layers: WORDS,
      clipVolume: 0.8,
    });
  });

  it("a step back to the editor keeps them too", async () => {
    await open();
    await choose();
    await press("next");
    await press("Hype buddies");
    await act(async () => overlay.back());
    await press("next");
    await press("Post Shot");
    expect(sent[0]).toMatchObject({ audience: "hypers" });
  });

  it("the next clip starts from the defaults, not from the last one's choices", async () => {
    await open();
    await choose();
    await press("next");
    await press("Hype buddies");
    await act(async () => overlay.back());
    await act(async () => overlay.back());
    await press("Discard");
    await choose();
    await press("next");
    await press("Post Shot");
    expect(sent[0]).toMatchObject({ audience: "everyone" });
  });

  it("a draft from before they were kept says so, because it opens as Everyone", async () => {
    shelf.kept = [{ id: "old", userId: "me", mode: "shot", file: new File(["x"], "c.mp4", { type: "video/mp4" }), thumb: null, track: null, edit: EDIT, caption: "", savedAt: 1 }];
    await open();
    await press("Continue draft");
    expect(toasts).toEqual(["This is an older draft. Check who can watch before you post."]);
  });
});
