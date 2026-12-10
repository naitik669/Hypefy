// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  LEGACY_POST_DRAFT_KEY,
  imageTypeOf,
  isAllowedPostImage,
  postDraftKey,
  postImageUpload,
  scheduleState,
} from "@/lib/post-compose";

/**
 * The post composer's quieter mistakes: a draft that showed up in another
 * account, a schedule that turned into "post now" without saying so, photos
 * dropped by Back, a good photo refused, and a PNG stored as a JPEG.
 */

const nav = vi.hoisted(() => ({ left: 0, pushed: [] as string[] }));
const overlay = vi.hoisted(() => ({ back: () => {} }));
const uploads = vi.hoisted(() => [] as Record<string, unknown>[]);
const picked = vi.hoisted(() => ({ at: "" }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: (to: string) => nav.pushed.push(to), replace() {}, refresh() {}, back() {} }),
}));
vi.mock("@/lib/safe-back", () => ({ safeBack: () => { nav.left += 1; } }));
vi.mock("@/lib/overlay-stack", () => ({
  // Honours `open`, as the real hook does — it returns before registering
  // when the overlay is shut. Ignoring it here meant whichever component
  // called the hook LAST won the back button, so adding a closed
  // BottomSheet to the composer silently stole it and two unrelated tests
  // failed. The mock was wrong, not the code.
  useOverlayBackButton: (open: boolean, onClose: () => void) => {
    if (open) overlay.back = onClose;
  },
}));
vi.mock("@/components/upload/UploadProvider", () => ({
  useUpload: () => ({ uploadPost: (a: Record<string, unknown>) => { uploads.push(a); } }),
}));
vi.mock("@/components/ui/MentionHashtagPicker", () => ({
  useMentionHashtag: () => ({ suggestions: [], reset() {} }),
  applySuggestion: (v: string, c: number) => ({ newValue: v, newCursor: c }),
  SuggestionDropdown: () => null,
}));
vi.mock("@/components/post/TopicSuggestions", () => ({ TopicSuggestions: () => null }));
vi.mock("@/components/post/ImageCropper", () => ({ ImageCropper: () => null }));
vi.mock("@/components/post/PostPreview", () => ({ PostPreview: () => createElement("div", { "data-preview": true }) }));
vi.mock("@/components/music/TrackPicker", () => ({ TrackPicker: () => null }));
vi.mock("@/components/music/TrackChip", () => ({ TrackChip: () => null }));
vi.mock("@/components/post/SchedulePicker", () => ({
  SchedulePicker: (p: { onConfirm: (at: string) => void }) =>
    createElement("button", { onClick: () => p.onConfirm(picked.at) }, "pick the time"),
}));

const local = (ms: number) => {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
};

describe("a picked photo", () => {
  it("is known by its extension when the gallery gives it no type", () => {
    expect(imageTypeOf({ type: "", name: "IMG_2041.JPG" })).toBe("image/jpeg");
    expect(isAllowedPostImage({ type: "", name: "IMG_2041.JPG" })).toBe(true);
    expect(isAllowedPostImage({ type: "", name: "shot.webp" })).toBe(true);
  });

  it("is still refused when it is not a kind a post can carry", () => {
    expect(isAllowedPostImage({ type: "image/gif", name: "a.gif" })).toBe(false);
    expect(isAllowedPostImage({ type: "", name: "notes.pdf" })).toBe(false);
    expect(isAllowedPostImage({ type: "", name: "noextension" })).toBe(false);
  });

  it("is stored as what it is, not always as a JPEG", () => {
    expect(postImageUpload({ type: "image/png", name: "a.png" })).toEqual({ ext: "png", contentType: "image/png" });
    expect(postImageUpload({ type: "image/webp", name: "a.webp" })).toEqual({ ext: "webp", contentType: "image/webp" });
    // A cropped photo is re-encoded, and a typeless one falls back.
    expect(postImageUpload({ type: "image/jpeg", name: "post.jpg" })).toEqual({ ext: "jpg", contentType: "image/jpeg" });
    expect(postImageUpload({ type: "", name: "x" })).toEqual({ ext: "jpg", contentType: "image/jpeg" });
  });
});

describe("a chosen time", () => {
  const now = Date.UTC(2026, 9, 6, 12, 0, 0);
  it("is a schedule while it is still ahead", () => {
    expect(scheduleState(null, now)).toBe("none");
    expect(scheduleState(new Date(now + 60 * 60 * 1000).toISOString(), now)).toBe("ok");
  });
  it("is not quietly 'post now' once it has gone by", () => {
    expect(scheduleState(new Date(now - 60 * 1000).toISOString(), now)).toBe("passed");
    // Too close to be "later" is the same answer.
    expect(scheduleState(new Date(now + 10 * 1000).toISOString(), now)).toBe("passed");
    expect(scheduleState("not a date", now)).toBe("passed");
  });
});

describe("the composer", () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    globalThis.URL.createObjectURL = () => "blob:photo";
    globalThis.URL.revokeObjectURL = () => {};
    localStorage.clear();
    nav.left = 0;
    nav.pushed.length = 0;
    uploads.length = 0;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    document.body.innerHTML = "";
  });

  const AUTHOR = { name: "Maya", username: "maya", hue: 120, avatarUrl: null };
  async function open(userId = "me") {
    const { PostComposer } = await import("@/components/post/PostComposer");
    await act(async () => root.render(createElement(PostComposer, { userId, author: AUTHOR })));
  }
  const fields = () => [...host.querySelectorAll("textarea")] as HTMLTextAreaElement[];
  async function write(text: string) {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    await act(async () => {
      set.call(fields()[0], text);
      fields()[0].dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const tap = (label: string) =>
    act(async () => {
      const b = [...document.querySelectorAll("button")].find((x) => x.textContent?.trim() === label);
      if (!b) throw new Error(`no button "${label}"`);
      (b as HTMLButtonElement).click();
    });
  async function addPhoto(name: string, type: string) {
    const input = host.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [new File(["x"], name, { type })], configurable: true });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  }

  it("keeps each account's draft to that account", async () => {
    localStorage.setItem(LEGACY_POST_DRAFT_KEY, JSON.stringify({ caption: "from whoever was here" }));
    localStorage.setItem(postDraftKey("someone-else"), JSON.stringify({ caption: "theirs" }));
    await open("me");
    await tap("Next");
    expect(fields().length).toBeGreaterThan(0);
    expect(fields().map((f) => f.value).join("")).toBe("");
    expect(host.textContent).not.toContain("Draft restored");
    // The shared one is gone; the other account's is untouched.
    expect(localStorage.getItem(LEGACY_POST_DRAFT_KEY)).toBeNull();
    expect(localStorage.getItem(postDraftKey("someone-else"))).toContain("theirs");

    await write("mine");
    expect(localStorage.getItem(postDraftKey("me"))).toContain("mine");
  });

  it("brings your own draft back, poll and all", async () => {
    localStorage.setItem(postDraftKey("me"), JSON.stringify({ caption: "tea or coffee", poll: ["tea", "coffee"] }));
    await open("me");
    expect(host.textContent).toContain("Draft restored");
    expect(fields()[0].value).toBe("tea or coffee");
    const options = [...host.querySelectorAll("input")].map((i) => (i as HTMLInputElement).value);
    expect(options).toEqual(expect.arrayContaining(["tea", "coffee"]));
  });

  it("schedules a post for a time that is still ahead", async () => {
    picked.at = local(Date.now() + 2 * 60 * 60 * 1000);
    await open();
    await tap("Next");
    await write("later");
    await tap("pick the time");
    await tap("Schedule");
    expect(uploads).toHaveLength(1);
    expect(uploads[0].scheduledAt).toBe(new Date(picked.at).toISOString());
    expect(nav.pushed).toEqual(["/create/scheduled"]);
  });

  it("does not post now when the chosen time has gone by: it says so", async () => {
    picked.at = local(Date.now() - 5 * 60 * 1000);
    await open();
    await tap("Next");
    await write("meant for later");
    await tap("pick the time");
    // Still a schedule on the button, because a time is still chosen.
    await tap("Schedule");
    expect(uploads).toHaveLength(0);
    expect(nav.pushed).toEqual([]);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("That time has passed");

    // Removing the schedule is how you post now.
    await act(async () => (host.querySelector('[aria-label="Cancel schedule"]') as HTMLButtonElement).click());
    expect(host.querySelector('[role="alert"]')).toBeNull();
    await tap("Post");
    expect(uploads).toHaveLength(1);
    expect(uploads[0].scheduledAt).toBeNull();
  });

  it("takes a photo the gallery gave no type to", async () => {
    await open();
    await addPhoto("IMG_2041.jpg", "");
    expect(host.textContent).not.toContain("Only JPEG, PNG, and WebP");
    expect(host.querySelectorAll('img[src="blob:photo"]').length).toBeGreaterThan(0);
  });

  it("asks before Back drops your photos, and not when there are none", async () => {
    await open();
    await tap("Next");
    await write("just words");
    // From the words back to the pictures first, then out.
    await act(async () => overlay.back());
    expect(nav.left).toBe(0);
    await act(async () => overlay.back());
    // Words are drafted on their own: nothing to ask.
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(nav.left).toBe(1);

    await addPhoto("a.jpg", "image/jpeg");
    await act(async () => overlay.back());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Your photo is not");
    expect(nav.left).toBe(1);
    await tap("Keep editing");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => overlay.back());
    await tap("Leave");
    expect(nav.left).toBe(2);
  });

  // Photos first, then details (chosen 3 Dec): Back from the words goes to
  // the pictures, not out of the composer.
  it("steps back from the details to the photos, not out of it", async () => {
    await open();
    expect(fields()).toHaveLength(0);
    expect(host.textContent).toContain("Tap to add photos");
    await tap("Next");
    await write("hello");
    expect(host.querySelector("[data-preview-card]")?.textContent).toContain("hello");
    await act(async () => overlay.back());
    expect(fields()).toHaveLength(0);
    expect(host.textContent).toContain("Tap to add photos");
    expect(nav.left).toBe(0);
  });

  it("a post can be words alone: Next is never locked", async () => {
    await open();
    await tap("Next");
    await write("just words");
    await tap("Post");
    expect(uploads).toHaveLength(1);
    expect(uploads[0].files).toEqual([]);
  });

  it("one caption box, and Add more opens the second", async () => {
    await open();
    await tap("Next");
    expect(fields()).toHaveLength(1);
    await tap("+ Add more");
    expect(fields()).toHaveLength(2);
  });

  it("a restored draft opens on the words, with its longer text showing", async () => {
    localStorage.setItem(postDraftKey("me"), JSON.stringify({ caption: "hi", body: "the long part" }));
    await open("me");
    expect(fields().map((f) => f.value)).toEqual(["hi", "the long part"]);
  });

  it("dragging a thumbnail onto another moves it there", async () => {
    let n = 0;
    globalThis.URL.createObjectURL = () => `blob:photo-${++n}`;
    await open();
    await addPhoto("a.jpg", "image/jpeg");
    await addPhoto("b.jpg", "image/jpeg");
    const order = () => [...host.querySelectorAll("[data-hero] img")].map((i) => i.getAttribute("src"));
    expect(order()).toEqual(["blob:photo-1", "blob:photo-2"]);

    const thumbs = () => [...host.querySelectorAll("[data-thumb]")] as HTMLElement[];
    const target = thumbs()[1];
    const was = document.elementFromPoint;
    document.elementFromPoint = () => target;
    try {
      await act(async () => thumbs()[0].dispatchEvent(new Event("pointerdown", { bubbles: true })));
      await act(async () => thumbs()[0].dispatchEvent(new Event("pointermove", { bubbles: true })));
      await act(async () => thumbs()[0].dispatchEvent(new Event("pointerup", { bubbles: true })));
    } finally {
      document.elementFromPoint = was;
    }
    expect(order()).toEqual(["blob:photo-2", "blob:photo-1"]);
  });

  it("under Auto, a new first picture sets the post's shape", async () => {
    let n = 0;
    globalThis.URL.createObjectURL = () => `blob:photo-${++n}`;
    // Photo 1 is wide, photo 2 is tall.
    const sizes: Record<string, [number, number]> = { "blob:photo-1": [1000, 500], "blob:photo-2": [500, 1000] };
    const RealImage = window.Image;
    class FakeImage {
      naturalWidth = 0;
      naturalHeight = 0;
      onload: (() => void) | null = null;
      set src(v: string) {
        [this.naturalWidth, this.naturalHeight] = sizes[v] ?? [0, 0];
        queueMicrotask(() => this.onload?.());
      }
    }
    (window as unknown as { Image: unknown }).Image = FakeImage;
    try {
      await open();
      await addPhoto("a.jpg", "image/jpeg");
      await addPhoto("b.jpg", "image/jpeg");
      const thumbs = () => [...host.querySelectorAll("[data-thumb]")] as HTMLElement[];
      const target = thumbs()[0];
      const was = document.elementFromPoint;
      document.elementFromPoint = () => target;
      try {
        await act(async () => thumbs()[1].dispatchEvent(new Event("pointerdown", { bubbles: true })));
        await act(async () => thumbs()[1].dispatchEvent(new Event("pointermove", { bubbles: true })));
      } finally {
        document.elementFromPoint = was;
      }
      await tap("Next");
      await tap("Post");
      expect(uploads[0].aspectRatio).toBe(0.5);
    } finally {
      (window as unknown as { Image: unknown }).Image = RealImage;
    }
  });

  it("the picture shows big on the first page, with its tools on it", async () => {
    await open();
    await addPhoto("a.jpg", "image/jpeg");
    const hero = host.querySelector("[data-hero]");
    expect(hero?.querySelector('img[src="blob:photo"]')).not.toBeNull();
    expect(hero?.querySelector('[aria-label="Remove image"]')).not.toBeNull();
    expect(hero?.querySelector('[aria-label="Describe photo 1"]')).not.toBeNull();
    // And the words are not on this page.
    expect(fields()).toHaveLength(0);
  });
});

describe("moveSlot", () => {
  it("moves one item and keeps the rest in order", async () => {
    const { moveSlot } = await import("@/lib/post-order");
    expect(moveSlot(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveSlot(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
  });
  it("an index outside the list changes nothing", async () => {
    const { moveSlot } = await import("@/lib/post-order");
    expect(moveSlot(["a", "b"], 0, 5)).toEqual(["a", "b"]);
    expect(moveSlot(["a", "b"], -1, 0)).toEqual(["a", "b"]);
  });
});

describe("comments on a new post", () => {
  it("is a switch: on means comments are open, and turning it off closes them", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    uploads.length = 0;
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const { PostComposer } = await import("@/components/post/PostComposer");
    await act(async () =>
      root.render(createElement(PostComposer, { userId: "me", author: { name: "Maya", username: "maya", hue: 120, avatarUrl: null } })),
    );
    const button = (label: string) =>
      [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
    await act(async () => button("Next").click());
    const sw = host.querySelector('[role="switch"][aria-label="Comments"]') as HTMLButtonElement;
    expect(sw.getAttribute("aria-checked")).toBe("true");
    await act(async () => sw.click());
    expect(sw.getAttribute("aria-checked")).toBe("false");

    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    const field = host.querySelector("textarea")!;
    await act(async () => {
      set.call(field, "quiet one");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Post").click());
    expect(uploads[0].commentsOff).toBe(true);
    await act(async () => root.unmount());
    document.body.innerHTML = "";
  });
});

describe("comments on a new Shot", () => {
  it("is the same switch: on means open, and it flips closeComments", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/create/ShotPreview.tsx", "utf8")
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/^import[\s\S]*?;$/gm, "");
    const at = src.indexOf('aria-label="Comments"');
    expect(at).toBeGreaterThan(-1);
    const tag = src.slice(src.lastIndexOf("<button", at), src.indexOf("</button>", at));
    expect(tag).toContain('role="switch"');
    expect(tag).toContain("aria-checked={!closeComments}");
    expect(tag).toContain("onClick={() => setCloseComments((v) => !v)}");
    // A row in the settings card since 4 Dec (layout A), so the full-size switch.
    expect(tag).toContain("<SwitchTrack on={!closeComments} />");
  });
});
