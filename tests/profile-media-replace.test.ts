// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * Replacing a banner or a profile picture must not destroy the one in use
 * until the new one is SAVED.
 *
 * The defect (live since #78, found 1 Dec 2026): the edit form deleted the
 * previous file from storage the moment a new one finished uploading, before
 * Save. Upload a new banner, change your mind, leave the page, and the
 * profile still points at the old file, which is gone: a blank banner.
 *
 * Driven through the real form with a fake bucket that holds objects, so the
 * test sees what is in storage, not which calls were made. A GIF banner is
 * the one upload that skips the cropper, so it can be driven without a
 * canvas.
 */

const U = "f7de5612-3fd9-41cb-9e0a-089c0a704576";
const BASE = "https://x.supabase.co/storage/v1/object/public";
const OLD_BANNER = `${U}/banner-1790000000000.jpg`;
const OLD_AVATAR = `${U}/avatar-1790000000000-s384.jpg`;
const OLD_AVATAR_FULL = `${U}/avatar-1790000000000.jpg`;

const store = new Map<string, Set<string>>();
const saved: Record<string, unknown>[] = [];
let compressTo: string | null = null;

vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, refresh() {} }) }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    storage: {
      from: (bucket: string) => {
        const objects = store.get(bucket) ?? store.set(bucket, new Set()).get(bucket)!;
        return {
          upload: async (path: string) => {
            objects.add(path);
            return { error: null };
          },
          remove: async (paths: string[]) => {
            for (const p of paths) objects.delete(p);
            return { data: [], error: null };
          },
          getPublicUrl: (path: string) => ({ data: { publicUrl: `${BASE}/${bucket}/${path}` } }),
        };
      },
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
  }),
}));
vi.mock("@/app/(app)/settings/profile/actions", () => ({
  updateProfile: async (input: Record<string, unknown>) => {
    saved.push(input);
    return { ok: true };
  },
}));
vi.mock("@/lib/banner-compress-client", () => ({
  compressGifBanner: async (gifPath: string) => {
    if (!compressTo) return null;
    // What the server does: the WebP beside it, the fresh GIF gone.
    store.get("banners")!.add(compressTo);
    store.get("banners")!.delete(gifPath);
    return { url: `${BASE}/banners/${compressTo}`, path: compressTo };
  },
}));

import { EditProfileForm } from "@/components/settings/EditProfileForm";

let root: Root;
let host: HTMLDivElement;

const initial = {
  displayName: "Naitik",
  username: "naitik",
  bio: "",
  avatarHue: 200,
  avatarUrl: `${BASE}/avatars/${OLD_AVATAR}`,
  bannerId: "",
  bannerUrl: `${BASE}/banners/${OLD_BANNER}`,
  profileTags: [],
  pronouns: null,
  interests: [],
  accentId: null,
  isPremium: true,
};

const flush = async () => {
  for (let i = 0; i < 10; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
};

async function uploadGifBanner() {
  const input = host.querySelector('input[accept*="image/gif"]') as HTMLInputElement;
  const gif = new File([new Uint8Array(2_000_000)], "b.gif", { type: "image/gif" });
  Object.defineProperty(input, "files", { value: [gif], configurable: true });
  await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
  await flush();
}

async function pressSave() {
  const button = [...host.querySelectorAll("button")].find((b) => /^Save/.test(b.textContent ?? ""));
  if (!button) throw new Error("no Save button");
  await act(async () => void button.click());
  await flush();
}

const banners = () => [...store.get("banners")!];
const newBanner = () => banners().find((p) => p !== OLD_BANNER);

beforeEach(() => {
  store.clear();
  store.set("banners", new Set([OLD_BANNER]));
  store.set("avatars", new Set([OLD_AVATAR, OLD_AVATAR_FULL]));
  saved.length = 0;
  compressTo = null;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("replacing a banner", () => {
  it("upload a new one and leave without saving: the old banner is still in storage", async () => {
    await act(async () => root.render(createElement(EditProfileForm, { userId: U, initial })));
    await uploadGifBanner();
    expect(newBanner()).toBeDefined();
    act(() => root.unmount());
    root = createRoot(host);

    expect(saved).toEqual([]);
    // What the saved profile still points at must still exist.
    expect(banners()).toContain(OLD_BANNER);
  });

  it("upload and save: the profile points at the new file, and the old one goes only then", async () => {
    await act(async () => root.render(createElement(EditProfileForm, { userId: U, initial })));
    await uploadGifBanner();
    expect(banners()).toContain(OLD_BANNER);

    await pressSave();
    expect(saved).toHaveLength(1);
    const now = newBanner()!;
    expect(saved[0].bannerUrl).toBe(`${BASE}/banners/${now}`);
    expect(banners()).toEqual([now]);
    // The picture was not touched, so nothing of it goes.
    expect([...store.get("avatars")!].sort()).toEqual([OLD_AVATAR, OLD_AVATAR_FULL].sort());
  });

  it("with the WebP swap: saved points at the WebP and the old banner goes at Save", async () => {
    compressTo = `${U}/banner-1796000000000.gif.webp`;
    await act(async () => root.render(createElement(EditProfileForm, { userId: U, initial })));
    await uploadGifBanner();
    expect(banners().sort()).toEqual([OLD_BANNER, compressTo].sort());

    await pressSave();
    expect(saved[0].bannerUrl).toBe(`${BASE}/banners/${compressTo}`);
    expect(banners()).toEqual([compressTo]);
  });

  it("two uploads then save: the one in between is cleared too, the saved one never", async () => {
    await act(async () => root.render(createElement(EditProfileForm, { userId: U, initial })));
    await uploadGifBanner();
    const first = newBanner()!;
    await new Promise((r) => setTimeout(r, 5)); // a new Date.now() stamp
    await uploadGifBanner();
    expect(banners()).toContain(OLD_BANNER);
    expect(banners()).toContain(first);

    await pressSave();
    const kept = saved[0].bannerUrl as string;
    expect(banners().map((p) => `${BASE}/banners/${p}`)).toEqual([kept]);
    expect(kept).not.toContain(first);
  });
});
