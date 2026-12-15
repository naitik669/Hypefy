import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  EDIT_COLUMNS,
  MAX_EDIT_TAGS,
  loadEditable,
  saveProfileEdit,
  toggleEditTag,
  togglePronouns,
  type EditForm,
} from "../apps/mobile/src/profile/edit";
import type { SetupClient } from "../apps/mobile/src/onboarding/setup";
import { AVATAR_FULL_EDGE, uploadPhoneAvatar, type PhoneBucket } from "../apps/mobile/src/profile/avatar-upload";

/**
 * Edit profile on the phone, held to the web's updateProfile action and its
 * uploadAvatar helper. The phone had no way to change a profile at all.
 */

const WEB_ACTION = readFileSync("src/app/(app)/settings/profile/actions.ts", "utf8");
const WEB_FORM = readFileSync("src/components/settings/EditProfileForm.tsx", "utf8");

type Call = { table: string; op: string; arg?: unknown; filters: [string, unknown][] };

function fake(answer: { data?: unknown; error?: { message: string; code?: string } | null }) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const chain = (op: string, arg?: unknown) => {
        const call: Call = { table, op, arg, filters: [] };
        calls.push(call);
        const f = {
          eq(c: string, v: unknown) {
            call.filters.push([c, v]);
            return f;
          },
          maybeSingle: () => Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null }),
          then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
            Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null }).then(res, rej),
        };
        return f;
      };
      return { select: (c: string) => chain("select", c), update: (r: Record<string, unknown>) => chain("update", r) };
    },
  };
  // The fake answers the calls these functions make; its `then` is looser
  // than PromiseLike's generic signature, so it is cast at the seam.
  return { client: client as unknown as SetupClient, calls };
}

const FORM: EditForm = {
  displayName: "  Maya  ",
  username: " Maya_R ",
  bio: "  ",
  tags: ["Artist"],
  pronouns: "she/her",
  avatarHue: 150,
  avatarUrl: "https://x/avatars/u1/avatar-1-s384.jpg",
  bannerId: "lime-pulse",
  bannerUrl: null,
  accentId: "violet",
  interests: ["Music"],
};

describe("saveProfileEdit (the web's updateProfile)", () => {
  it("writes the trimmed, lower-cased values to your own row, and only the columns it edits", async () => {
    const { client, calls } = fake({});
    expect(await saveProfileEdit(client, "u1", FORM)).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ table: "profiles", op: "update", filters: [["id", "u1"]] });
    expect(calls[0].arg).toEqual({
      username: "maya_r",
      display_name: "Maya",
      bio: null,
      profile_tags: ["Artist"],
      pronouns: "she/her",
      // Since 15 Dec 2026 the phone edits everything the web's form does,
      // so the update carries the web action's other four columns too.
      interests: ["Music"],
      accent_id: "violet",
      avatar_hue: 150,
      avatar_url: "https://x/avatars/u1/avatar-1-s384.jpg",
      banner_id: "lime-pulse",
      banner_url: null,
    });
  });

  it("drops pronouns that are not on the list, as the web does", async () => {
    const { client, calls } = fake({});
    await saveProfileEdit(client, "u1", { ...FORM, pronouns: "xe/xem" });
    expect((calls[0].arg as { pronouns: unknown }).pronouns).toBeNull();
  });

  it("refuses a bad username or no name, in the web's words, without writing", async () => {
    const { client, calls } = fake({});
    const bad = await saveProfileEdit(client, "u1", { ...FORM, username: "ab" });
    const noName = await saveProfileEdit(client, "u1", { ...FORM, displayName: "  " });
    expect(bad).toEqual({ ok: false, error: "Pick a valid username (3–20 chars, a–z 0–9 . _)." });
    expect(noName).toEqual({ ok: false, error: "Add a display name." });
    expect(WEB_ACTION).toContain("Pick a valid username (3–20 chars, a–z 0–9 . _).");
    expect(WEB_ACTION).toContain("Add a display name.");
    expect(calls).toHaveLength(0);
  });

  it("says a taken username as the web does, and any other failure as it is", async () => {
    const taken = await saveProfileEdit(fake({ error: { message: "dup", code: "23505" } }).client, "u1", FORM);
    expect(taken).toEqual({ ok: false, error: "That username is taken. Try another." });
    expect(WEB_ACTION).toContain("That username is taken. Try another.");
    const other = await saveProfileEdit(fake({ error: { message: "permission denied" } }).client, "u1", FORM);
    expect(other).toEqual({ ok: false, error: "permission denied" });
  });

  it("signed out is said, not attempted", async () => {
    const { client, calls } = fake({});
    expect(await saveProfileEdit(client, "", FORM)).toEqual({
      ok: false,
      error: "You're signed out. Sign in and try again.",
    });
    expect(calls).toHaveLength(0);
  });
});

describe("loadEditable", () => {
  it("reads your row into the form", async () => {
    const { client, calls } = fake({
      data: {
        display_name: "Maya", username: "maya", bio: null, profile_tags: null,
        pronouns: "retired", avatar_hue: null, avatar_url: null,
        banner_id: null, banner_url: null, accent_id: null, interests: null, is_premium: null,
      },
    });
    const res = await loadEditable(client, "u1");
    expect(calls[0]).toMatchObject({ op: "select", arg: EDIT_COLUMNS, filters: [["id", "u1"]] });
    expect(res).toEqual({
      ok: true,
      // Banner, accent and interests read since 15 Dec 2026; an unset
      // banner is the web's default preset, as getProfile gives it.
      form: {
        displayName: "Maya", username: "maya", bio: "", tags: [], pronouns: null, avatarHue: 200, avatarUrl: null,
        bannerId: "lime-pulse", bannerUrl: null, accentId: null, interests: [],
      },
      isPremium: false,
    });
  });

  it("a refused read is an error, never an empty form someone could save over their profile", async () => {
    expect(await loadEditable(fake({ error: { message: "offline" } }).client, "u1")).toEqual({ ok: false, error: "offline" });
    expect(await loadEditable(fake({ data: null }).client, "u1")).toEqual({ ok: false, error: "Couldn't find your profile." });
  });
});

describe("tags and pronouns", () => {
  it("up to the web's five tags", () => {
    expect(WEB_FORM).toMatch(/: prev\.length >= 5/);
    expect(MAX_EDIT_TAGS).toBe(5);
    const four = ["a", "b", "c", "d"];
    expect(toggleEditTag(four, "e")).toEqual(["a", "b", "c", "d", "e"]);
    expect(toggleEditTag([...four, "e"], "f")).toEqual(["a", "b", "c", "d", "e"]);
    expect(toggleEditTag(four, "b")).toEqual(["a", "c", "d"]);
  });

  it("tapping the chosen pronouns turns them off", () => {
    expect(togglePronouns(null, "he/him")).toBe("he/him");
    expect(togglePronouns("he/him", "he/him")).toBeNull();
    expect(togglePronouns("he/him", "she/her")).toBe("she/her");
  });
});

describe("uploadPhoneAvatar (the web's uploadAvatar)", () => {
  function bucket(fail: string[] = []) {
    const ups: { path: string; size: number; options: unknown }[] = [];
    const b: PhoneBucket = {
      upload(path, body, options) {
        ups.push({ path, size: body.byteLength, options });
        return Promise.resolve({ error: fail.some((f) => path.includes(f)) ? { message: `no ${path}` } : null });
      },
      getPublicUrl: (path) => ({ data: { publicUrl: `https://x/avatars/${path}` } }),
    };
    return { b, ups };
  }
  const render = (sizes: Record<number, number>) => async (_uri: string, edge: number) => {
    if (!(edge in sizes)) throw new Error("no render");
    return new ArrayBuffer(sizes[edge]);
  };

  it("two files at the shared paths; the url is the small one", async () => {
    const { b, ups } = bucket();
    const res = await uploadPhoneAvatar({ bucket: b, userId: "u1", uri: "file:///p.jpg", render: render({ 1080: 900, 384: 100 }), now: () => 7 });
    expect(ups.map((u) => [u.path, u.size])).toEqual([["u1/avatar-7.jpg", 900], ["u1/avatar-7-s384.jpg", 100]]);
    expect(ups[0].options).toEqual({ upsert: false, cacheControl: "3600", contentType: "image/jpeg" });
    expect(res).toEqual({ ok: true, url: "https://x/avatars/u1/avatar-7-s384.jpg", paths: ["u1/avatar-7-s384.jpg", "u1/avatar-7.jpg"] });
    expect(AVATAR_FULL_EDGE).toBe(1080);
  });

  it("the full one failing is the error", async () => {
    const { b } = bucket(["avatar-7.jpg"]);
    const res = await uploadPhoneAvatar({ bucket: b, userId: "u1", uri: "u", render: render({ 1080: 900, 384: 100 }), now: () => 7 });
    expect(res).toEqual({ ok: false, message: "no u1/avatar-7.jpg" });
  });

  it("a photo that cannot be read is said", async () => {
    const { b, ups } = bucket();
    const res = await uploadPhoneAvatar({ bucket: b, userId: "u1", uri: "u", render: render({}), now: () => 7 });
    expect(res).toEqual({ ok: false, message: "Couldn't read that photo. Try another." });
    expect(ups).toHaveLength(0);
  });

  it("the small one failing, or not being smaller, keeps the full one alone", async () => {
    for (const [sizes, fail] of [
      [{ 1080: 900 }, []],
      [{ 1080: 900, 384: 900 }, []],
      [{ 1080: 900, 384: 100 }, ["s384"]],
    ] as const) {
      const { b } = bucket([...fail]);
      const res = await uploadPhoneAvatar({ bucket: b, userId: "u1", uri: "u", render: render(sizes), now: () => 7 });
      expect(res).toEqual({ ok: true, url: "https://x/avatars/u1/avatar-7.jpg", paths: ["u1/avatar-7.jpg"] });
    }
  });
});

describe("the screen", () => {
  const screen = readFileSync("apps/mobile/app/settings/profile.tsx", "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  it("crops square in the system picker and uploads to avatars", () => {
    expect(screen).toMatch(/allowsEditing: true,\s*aspect: \[1, 1\]/);
    expect(screen).toMatch(/bucket: supabase\.storage\.from\("avatars"\)/);
  });

  it("saves through saveProfileEdit and goes back only when it worked", () => {
    // 15 Dec 2026: between saving and leaving, the replaced files are removed
    // (the web's order) — still only after a save that worked.
    expect(screen).toMatch(/const result = await saveProfileEdit\(supabase as never, userId, form\);[\s\S]*?if \(!result\.ok\) \{\s*setError\(result\.error\);\s*return;\s*\}\s*for \(const stale of staleFiles\(replaced\.current, form, userId\)\) \{[\s\S]*?\}\s*replaced\.current = \[\];\s*router\.back\(\);/);
  });

  it("a refused load shows the reason and a retry, never the form", () => {
    expect(screen).toMatch(/if \(loadError\) \{[\s\S]*?\{loadError\}[\s\S]*?Try again/);
  });
});
