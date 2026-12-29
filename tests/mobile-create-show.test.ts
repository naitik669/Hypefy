import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  SHOW_BUCKET,
  publishPhoneShow,
  showFailureMessage,
  showProblem,
  type ShowClient,
  type ShowMedia,
} from "../apps/mobile/src/create/show";
import type { UploadVideo } from "../apps/mobile/src/create/shot";
import { MAX_SHOW_MB } from "../packages/core/src/poster-frames";
import { publishFailureMessage } from "@/lib/show-publish";

/**
 * A Show from the phone's gallery, put up the way the web's publishShow
 * puts one up. Driven against fakes.
 */

describe("what the bucket would refuse is refused as it is picked", () => {
  it("a clip over the 25 MB Show bucket, in the web's words", () => {
    expect(
      showProblem({ uri: "file:///a.mp4", mime: "video/mp4", size: MAX_SHOW_MB * 1024 * 1024 + 1, isVideo: true }),
    ).toBe("That's 25MB. Shows can be up to 25MB.");
  });

  it("a clip in a format the bucket does not take", () => {
    expect(showProblem({ uri: "file:///a.mkv", mime: "video/x-matroska", size: 10, isVideo: true })).toMatch(
      /format isn't supported/,
    );
  });

  it("a photo, and a clip that fits, are fine", () => {
    expect(showProblem({ uri: "file:///a.heic", mime: null, size: 9_000_000, isVideo: false })).toBeNull();
    expect(showProblem({ uri: "file:///a.mov", mime: null, size: 10, isVideo: true })).toBeNull();
  });
});

function fakeClient(opts: { blocked?: boolean; uploadFails?: boolean; posterFails?: boolean; signedFails?: boolean; insertError?: unknown; claimThrows?: boolean; collabFails?: number; undoThrows?: boolean } = {}) {
  const order: string[] = [];
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const rows: Record<string, unknown>[] = [];
  const uploads: { path: string; options: unknown }[] = [];
  const buckets: string[] = [];
  let collabs = 0;
  const client: ShowClient = {
    async rpc(fn, args) {
      order.push(fn);
      rpcs.push({ fn, args });
      if (fn === "claim_media" && opts.claimThrows) throw new Error("down");
      if (fn === "create_show_collab") {
        collabs += 1;
        return collabs === opts.collabFails ? { data: null, error: { message: "no" } } : { data: `collab-${collabs}`, error: null };
      }
      if (fn === "leave_show_collab" && opts.undoThrows) throw new Error("down");
      return { data: fn === "check_media" ? !!opts.blocked : null, error: null };
    },
    storage: {
      from(bucket) {
        buckets.push(bucket);
        return {
          async createSignedUploadUrl(path: string) {
            order.push(`sign ${path}`);
            return opts.signedFails
              ? { data: null, error: { message: "no" } }
              : { data: { signedUrl: `https://signed/${path}` }, error: null };
          },
          async upload(path: string, _body: ArrayBuffer, options: unknown) {
            order.push(`upload ${path}`);
            uploads.push({ path, options });
            const poster = path.endsWith("-poster.jpg");
            return { error: (poster ? opts.posterFails : opts.uploadFails) ? { message: "no" } : null };
          },
          getPublicUrl(path: string) {
            return { data: { publicUrl: `https://cdn/${path}` } };
          },
        };
      },
    },
    from: () => ({
      insert(row) {
        order.push("insert");
        rows.push(row);
        return {
          select: () => ({
            single: async () =>
              opts.insertError ? { data: null, error: opts.insertError } : { data: { id: "show-1" }, error: null },
          }),
        };
      },
    }),
  };
  return { client, order, rpcs, rows, uploads, buckets };
}

function uploader(ok = true) {
  const calls: { url: string; uri: string; type: string }[] = [];
  const upload: UploadVideo = async (url, uri, type) => {
    calls.push({ url, uri, type });
    return ok ? { ok: true } : { ok: false, error: "no" };
  };
  return { upload, calls };
}

const photo = (hash: string | null = "aaaaaaaaaaaaaaaa"): ShowMedia => ({ kind: "photo", bytes: new ArrayBuffer(10), hash });
const video = (hash: string | null = "bbbbbbbbbbbbbbbb", poster = true): ShowMedia => ({
  kind: "video",
  video: { uri: "file:///c.mov", mime: null, size: 10, duration: 12 },
  poster: poster ? { bytes: new ArrayBuffer(10), hash } : null,
});
let t = 0;
const args = (over: Record<string, unknown> = {}) => ({
  userId: "me",
  media: photo(),
  caption: "",
  audience: "everyone" as const,
  lifetimeHours: 24 as const,
  upload: uploader().upload,
  now: () => 9000 + t++,
  ...over,
});

describe("the words are the web's", () => {
  it("each reason says what publishFailureMessage says", () => {
    for (const reason of ["upload", "insert", "blocked", "prompt"] as const) {
      expect(showFailureMessage(reason)).toBe(publishFailureMessage(reason));
    }
  });
});

describe("a Show, start to finish", () => {
  it("a photo that matches one taken down stops it before anything uploads", async () => {
    const f = fakeClient({ blocked: true });
    expect(await publishPhoneShow(f.client, args())).toEqual({ ok: false, reason: "blocked" });
    expect(f.order).toEqual(["check_media"]);
    expect(publishFailureMessage("blocked")).toBe("That can't be posted.");
  });

  it("a clip is checked by its poster", async () => {
    const f = fakeClient({ blocked: true });
    const u = uploader();
    expect(await publishPhoneShow(f.client, args({ media: video(), upload: u.upload }))).toEqual({ ok: false, reason: "blocked" });
    expect(f.rpcs[0].args).toEqual({ p_hash: "bbbbbbbbbbbbbbbb" });
    expect(u.calls).toHaveLength(0);
  });

  it("no hash is let through unchecked", async () => {
    const f = fakeClient({ blocked: true });
    expect(await publishPhoneShow(f.client, args({ media: photo(null) }))).toEqual({ ok: true, id: "show-1" });
    expect(f.rpcs).toHaveLength(0);
  });

  it("a photo goes to show-media under the author's id as a JPEG", async () => {
    const f = fakeClient();
    await publishPhoneShow(f.client, args());
    expect(f.buckets.every((b) => b === SHOW_BUCKET)).toBe(true);
    expect(f.uploads[0].path).toMatch(/^me\/\d+\.jpg$/);
    expect(f.uploads[0].options).toEqual({ contentType: "image/jpeg", upsert: false });
  });

  it("a clip streams to a signed URL with its type, then its poster", async () => {
    const f = fakeClient();
    const u = uploader();
    await publishPhoneShow(f.client, args({ media: video(), upload: u.upload }));
    expect(u.calls[0].url).toMatch(/^https:\/\/signed\/me\/\d+\.mov$/);
    expect(u.calls[0].type).toBe("video/quicktime");
    expect(f.rows[0].poster_url).toMatch(/-poster\.jpg$/);
    expect(f.rows[0].media_url).toMatch(/\.mov$/);
  });

  it("a failed upload writes no Show", async () => {
    for (const f of [fakeClient({ uploadFails: true })]) {
      expect(await publishPhoneShow(f.client, args())).toEqual({ ok: false, reason: "upload" });
      expect(f.rows).toHaveLength(0);
    }
    const signed = fakeClient({ signedFails: true });
    expect(await publishPhoneShow(signed.client, args({ media: video() }))).toEqual({ ok: false, reason: "upload" });
    expect(signed.rows).toHaveLength(0);
    const streamed = fakeClient();
    expect(await publishPhoneShow(streamed.client, args({ media: video(), upload: uploader(false).upload }))).toEqual({
      ok: false,
      reason: "upload",
    });
    expect(streamed.rows).toHaveLength(0);
  });

  it("a poster that fails does not cost the Show", async () => {
    const f = fakeClient({ posterFails: true });
    expect(await publishPhoneShow(f.client, args({ media: video() }))).toEqual({ ok: true, id: "show-1" });
    expect(f.rows[0].poster_url).toBeNull();
  });

  it("the row is the web's row", async () => {
    const f = fakeClient();
    await publishPhoneShow(f.client, args({ caption: "  hi @maya @maya ", audience: "hypers", lifetimeHours: 48 }));
    const row = f.rows[0];
    expect(row).toMatchObject({
      user_id: "me",
      caption: "hi @maya @maya",
      track: null,
      mentions: ["maya"],
      layers: [],
      audience: "hypers",
      lifetime_hours: 48,
      collab_id: null,
      poster_url: null,
    });
    expect(row.media_url).toMatch(/^https:\/\/cdn\/me\/\d+\.jpg$/);
  });

  it("a clip stores which part plays, as the web's trimToStore", async () => {
    const f = fakeClient();
    await publishPhoneShow(f.client, args({ media: video(), trim: { start: 2.5, end: 9 }, duration: 12 }));
    expect(f.rows[0]).toMatchObject({ trim_start: 2.5, trim_end: 9 });
    const whole = fakeClient();
    await publishPhoneShow(whole.client, args({ media: video(), trim: { start: 0, end: 12 }, duration: 12 }));
    expect(whole.rows[0]).toMatchObject({ trim_start: null, trim_end: null });
  });

  it("a photo carries no window, whatever is passed", async () => {
    const f = fakeClient();
    await publishPhoneShow(f.client, args({ trim: { start: 2, end: 5 }, duration: 12 }));
    expect(f.rows[0]).not.toHaveProperty("trim_start");
    expect(f.rows[0]).not.toHaveProperty("trim_end");
  });

  it("an empty caption is null, and an unknown lifetime is the short one", async () => {
    const f = fakeClient();
    await publishPhoneShow(f.client, args({ lifetimeHours: 7 as never }));
    expect(f.rows[0].caption).toBeNull();
    expect(f.rows[0].lifetime_hours).toBe(24);
    expect(f.rows[0].audience).toBe("everyone");
  });

  it("the hash is claimed against the Show after it exists, by the poster's url for a clip", async () => {
    const a = fakeClient();
    await publishPhoneShow(a.client, args());
    const claimA = a.rpcs.find((r) => r.fn === "claim_media")!.args;
    expect(claimA).toEqual({ p_target_type: "show", p_target_id: "show-1", p_url: a.rows[0].media_url, p_hash: "aaaaaaaaaaaaaaaa" });
    expect(a.order.indexOf("claim_media")).toBeGreaterThan(a.order.indexOf("insert"));

    const b = fakeClient();
    await publishPhoneShow(b.client, args({ media: video() }));
    expect(b.rpcs.find((r) => r.fn === "claim_media")!.args.p_url).toBe(b.rows[0].poster_url);
  });

  it("a claim that fails does not fail a Show that is live", async () => {
    const f = fakeClient({ claimThrows: true });
    expect(await publishPhoneShow(f.client, args())).toEqual({ ok: true, id: "show-1" });
  });

  it("a refused insert is reported", async () => {
    const f = fakeClient({ insertError: { message: "denied" } });
    expect(await publishPhoneShow(f.client, args())).toEqual({ ok: false, reason: "insert" });
    expect(f.rpcs.filter((r) => r.fn === "claim_media")).toHaveLength(0);
  });
});

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

describe("the screen", () => {
  const src = code("apps/mobile/app/create-show.tsx");
  const publish = src.slice(src.indexOf("const publish = useCallback"), src.indexOf("if (!picked)"));

  it("the two share buttons are the web's, each posting to its room", () => {
    expect(src).toMatch(/accessibilityLabel="Your Show"[\s\S]{0,120}onPress=\{\(\) => void publish\("everyone"\)\}/);
    expect(src).toMatch(/accessibilityLabel="Hype buddies"[\s\S]{0,120}onPress=\{\(\) => void publish\("hypers"\)\}/);
  });

  it("posts through publishPhoneShow, a photo fitted and hashed, a clip with its poster", () => {
    expect(publish).toMatch(/await publishPhoneShow\(/);
    // 18 Dec 2026: the still is the photo with its drawing painted in, when
    // something was drawn (tests/mobile-show-draw), else the photo picked.
    expect(publish).toMatch(/const still = drawn \?\? picked;/);
    expect(publish).toMatch(/fitWithin\(still\.width, still\.height, UPLOAD_MAX_EDGE\)/);
    expect(publish).toMatch(/hash: await hashOf\(still\.uri, render\)/);
    // 15 Dec 2026: a clip's poster is the first frame of the window that
    // plays (the web's capturePoster(trim.start)), and the window is sent.
    expect(publish).toMatch(/await preparePoster\(video, trim\.start, grab, render\)/);
    expect(publish).toMatch(/\.\.\.\(picked\.isVideo \? \{ trim, duration: picked\.duration \} : \{\}\)/);
    expect(publish, "the screen writes Shows itself").not.toMatch(/\.from\("shows"\)|\.upload\(/);
  });

  it("a failure keeps the picture and says what the web says", () => {
    const failed = publish.slice(publish.indexOf("if (!result.ok)"), publish.indexOf('router.replace("/home")'));
    expect(failed).toMatch(/setError\(showFailureMessage\(result\.reason\)\)/);
    expect(failed).not.toMatch(/setPicked/);
  });

  it("the lifetimes are core's, and the caption keeps the tag limit", () => {
    expect(src).toMatch(/SHOW_LIFETIMES\.map/);
    expect(src).toMatch(/onChangeText=\{onCaption\}/);
    expect(src).toMatch(/acceptCaptionEdit\(prev, next\)/);
  });

  it("and the camera screen leads to it", () => {
    // 14 Dec: the camera is the Create screen's (app/create/index.tsx), as
    // on the web; the post composer no longer has one.
    // 16 Dec 2026: a Show also carries on an Add yours's collab id, if it came with one.
    // 18 Dec 2026: a Shot also carries the camera's song (tests/mobile-shot-songs).
    expect(code("apps/mobile/app/create/index.tsx")).toMatch(/if \(mode === "show"\) \{\s*router\.push\(\{ pathname: "\/create-show", params: \{ \.\.\.toParams\(h\), \.\.\.\(collab \? \{ collab \} : \{\}\) \} \}\);\s*return;\s*\}\s*router\.push\(\{ pathname: "\/create-shot", params: \{ \.\.\.toParams\(h\), \.\.\.\(track \? \{ sound: soundToParam\(track\) \} : \{\}\) \} \}\);/);
  });
});

describe("adding to a shared Show (Add yours), 16 Dec 2026", () => {
  const carried = {
    id: "l1",
    type: "addyours",
    x: 0.4,
    y: 0.6,
    scale: 1.2,
    rotation: -8,
    look: 1,
    payload: { prompt: "Your desk @maya", collabId: "11111111-1111-1111-1111-111111111111" },
  } as never;

  it("the row carries the collab and the sticker, as the web's publishShow writes them", async () => {
    const f = fakeClient();
    await publishPhoneShow(
      f.client,
      args({ caption: "mine @ana", collabId: "11111111-1111-1111-1111-111111111111", layers: [carried] }),
    );
    expect(f.rows[0]).toMatchObject({
      collab_id: "11111111-1111-1111-1111-111111111111",
      layers: [carried],
    });
  });

  it("names on the picture reach their owners as well as names in the caption", async () => {
    const mention = { id: "m", type: "mention", x: 0.5, y: 0.5, scale: 1, rotation: 0, look: 0, payload: { username: "maya" } } as never;
    const f = fakeClient();
    await publishPhoneShow(f.client, args({ caption: "hi @ana", layers: [mention] }));
    expect(f.rows[0].mentions).toEqual(["ana", "maya"]);
  });
});

// 24 Dec 2026, defect: see tests/mobile-create-shot — the same stranding on a Show.
describe("a Show that fails after uploading leaves nothing behind", () => {
  it("a refused row releases the picture", async () => {
    const f = fakeClient({ insertError: { message: "refused" } });
    const released: unknown[] = [];
    const out = await publishPhoneShow(f.client, { ...args(), release: (files) => released.push(...files) });
    expect(out).toEqual({ ok: false, reason: "insert" });
    expect(released).toEqual([{ bucket: "show-media", path: expect.stringMatching(/^me\/\d+\.jpg$/) }]);
  });

  it("a refused row releases a clip and its poster", async () => {
    const f = fakeClient({ insertError: { message: "refused" } });
    const released: { path: string }[] = [];
    await publishPhoneShow(f.client, { ...args({ media: video() }), release: (files) => released.push(...files) });
    expect(released.map((r) => r.path.endsWith("-poster.jpg"))).toEqual([false, true]);
  });

  it("a posted Show releases nothing", async () => {
    const f = fakeClient();
    const released: unknown[] = [];
    await publishPhoneShow(f.client, { ...args(), release: (files) => released.push(...files) });
    expect(released).toHaveLength(0);
  });
});

// Defect (audit, 25 Dec 2026): an Add yours made in the app went up with no
// shared Show behind it, so nobody could answer it.
describe("an Add yours of your own", () => {
  const ask = (id: string, payload: object) => ({ id, type: "addyours", x: 0.5, y: 0.5, scale: 1, rotation: 0, look: 0, payload }) as never;
  const named = (f: ReturnType<typeof fakeClient>, fn: string) => f.rpcs.filter((r) => r.fn === fn).map((r) => r.args);

  it("gets a shared Show named after it once the picture is up, and the row points at it", async () => {
    const f = fakeClient();
    const out = await publishPhoneShow(f.client, args({ layers: [ask("a", { prompt: "Your desk" })] }));
    expect(out).toEqual({ ok: true, id: "show-1" });
    expect(named(f, "create_show_collab")).toEqual([{ p_title: "Your desk" }]);
    expect(f.order.filter((o) => /upload|create_show|insert/.test(o)).map((o) => o.split(" ")[0])).toEqual(["upload", "create_show_collab", "insert"]);
    expect((f.rows[0].layers as { payload: unknown }[])[0].payload).toEqual({ prompt: "Your desk", collabId: "collab-1" });
    // The Show asks; it is not itself an answer.
    expect(f.rows[0].collab_id).toBeNull();
    expect(named(f, "leave_show_collab")).toEqual([]);
  });

  it("one carried from somebody else's Show keeps theirs", async () => {
    const f = fakeClient();
    const theirs = ask("a", { prompt: "Your desk", collabId: "c9" });
    await publishPhoneShow(f.client, args({ collabId: "c9", layers: [theirs] }));
    expect(named(f, "create_show_collab")).toEqual([]);
    expect(f.rows[0].layers).toEqual([theirs]);
  });

  it("refused: nothing is posted, the file goes back and one already made is closed", async () => {
    const f = fakeClient({ collabFails: 2 });
    const released: unknown[] = [];
    const out = await publishPhoneShow(f.client, args({ layers: [ask("a", { prompt: "One" }), ask("b", { prompt: "Two" })], release: (files: unknown[]) => released.push(...files) }));
    expect(out).toEqual({ ok: false, reason: "prompt" });
    expect(f.rows).toHaveLength(0);
    expect(released).toHaveLength(1);
    expect(named(f, "leave_show_collab")).toEqual([{ p_collab: "collab-1" }]);
  });

  it("a refused row closes it again, and a close that breaks does not hide why", async () => {
    for (const undoThrows of [false, true]) {
      const f = fakeClient({ insertError: { message: "refused" }, undoThrows });
      const out = await publishPhoneShow(f.client, args({ layers: [ask("a", { prompt: "One" })] }));
      expect(out).toEqual({ ok: false, reason: "insert" });
      expect(named(f, "leave_show_collab")).toEqual([{ p_collab: "collab-1" }]);
    }
  });
});
