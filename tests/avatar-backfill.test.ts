import { describe, it, expect } from "vitest";
import { backfillAvatars, oldAvatarPath, smallPathFor, type BackfillDeps } from "@/lib/avatar-backfill";
import { avatarFullUrl } from "@hypefy/core/avatar-variants";

/**
 * Small copies for photos uploaded before PR 129. The module takes its
 * storage and database as arguments, so these drive it end to end.
 */
const BASE = "https://x.supabase.co/storage/v1/object/public/avatars/";

function fake(profiles: { id: string; avatar_url: string | null }[], opts: { missing?: string[]; failUpload?: boolean; changed?: string[] } = {}) {
  const uploads: string[] = [];
  const urls = new Map(profiles.map((p) => [p.id, p.avatar_url]));
  const order: string[] = [];
  const deps: BackfillDeps = {
    listProfiles: async () => profiles,
    download: async (path) => (opts.missing?.includes(path) ? null : new Uint8Array([1, 2, 3])),
    shrink: async (b) => {
      order.push("shrink");
      return b.slice(0, 1);
    },
    upload: async (path) => {
      order.push("upload");
      if (opts.failUpload) return false;
      uploads.push(path);
      return true;
    },
    publicUrl: (path) => BASE + path,
    setUrl: async (id, from, to) => {
      order.push("setUrl");
      if (opts.changed?.includes(id) || urls.get(id) !== from) return false;
      urls.set(id, to);
      return true;
    },
  };
  return { deps, uploads, urls, order };
}

describe("making the small copies", () => {
  it("copies an old photo, points the profile at the copy, and the full one is still found", async () => {
    const f = fake([{ id: "u1", avatar_url: `${BASE}u1/avatar-100.jpg` }]);
    const r = await backfillAvatars(f.deps);
    expect(r.done).toEqual(["u1"]);
    expect(f.uploads).toEqual(["u1/avatar-100-s384.jpg"]);
    expect(f.urls.get("u1")).toBe(`${BASE}u1/avatar-100-s384.jpg`);
    expect(avatarFullUrl(f.urls.get("u1")!)).toBe(`${BASE}u1/avatar-100.jpg`);
    expect(f.order).toEqual(["shrink", "upload", "setUrl"]);
  });

  it("leaves alone a photo that is already small, and someone with none", async () => {
    const f = fake([
      { id: "u1", avatar_url: `${BASE}u1/avatar-100-s384.jpg` },
      { id: "u2", avatar_url: null },
    ]);
    const r = await backfillAvatars(f.deps);
    expect(r).toEqual({ done: [], skipped: [] });
    expect(f.order).toEqual([]);
  });

  it("never points a profile at a copy that was not saved", async () => {
    const f = fake([{ id: "u1", avatar_url: `${BASE}u1/avatar-100.jpg` }], { failUpload: true });
    const r = await backfillAvatars(f.deps);
    expect(r.done).toEqual([]);
    expect(r.skipped).toEqual([{ id: "u1", reason: "small copy could not be saved" }]);
    expect(f.order).not.toContain("setUrl");
    expect(f.urls.get("u1")).toBe(`${BASE}u1/avatar-100.jpg`);
  });

  it("skips a photo it cannot read, and one changed while it ran", async () => {
    const f = fake(
      [
        { id: "u1", avatar_url: `${BASE}u1/avatar-1.jpg` },
        { id: "u2", avatar_url: `${BASE}u2/avatar-2.jpg` },
      ],
      { missing: ["u1/avatar-1.jpg"], changed: ["u2"] },
    );
    const r = await backfillAvatars(f.deps);
    expect(r.skipped).toEqual([
      { id: "u1", reason: "full photo could not be read" },
      { id: "u2", reason: "photo changed while this ran" },
    ]);
  });

  it("only touches the owner's own .jpg in the avatars bucket", () => {
    expect(oldAvatarPath("u1", `${BASE}u2/avatar-1.jpg`)).toEqual({ reason: "not in the owner's folder" });
    expect(oldAvatarPath("u1", `${BASE}u1/avatar-1.png`)).toEqual({ reason: "not a .jpg" });
    expect(oldAvatarPath("u1", "https://cdn.example.com/u1.jpg")).toEqual({ reason: "not in the avatars bucket" });
    expect(oldAvatarPath("u1", `${BASE}u1/avatar-1.jpg?t=5`)).toEqual({ path: "u1/avatar-1.jpg" });
    expect(smallPathFor("u1/avatar-1.jpg")).toBe("u1/avatar-1-s384.jpg");
  });
});
