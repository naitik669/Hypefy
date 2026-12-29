import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import {
  SHOT_BLOCKED_MESSAGE,
  SHOT_BUCKET,
  extensionOf,
  preparePoster,
  publishShot,
  shotProblem,
  trimProblem,
  type GrabFrame,
  type PickedVideo,
  type Poster,
  type ShotClient,
  type UploadVideo,
} from "../apps/mobile/src/create/shot";
import type { Render } from "../apps/mobile/src/create/photo-prep";
import { MAX_SHOT_MB, POSTER_WIDTH, posterTimes } from "../packages/core/src/poster-frames";
import { MAX_SHOT_SECS } from "../packages/core/src/shot-trim";

/**
 * A Shot from the phone's gallery, posted the way the web's
 * UploadProvider.runShot posts one. Driven against fakes.
 */

function solidPng(width: number, height: number, value: number): ArrayBuffer {
  const stride = width * 4;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * (stride + 1) + 1 + x * 4;
      raw[i] = raw[i + 1] = raw[i + 2] = value;
      raw[i + 3] = 255;
    }
  }
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    new DataView(out.buffer).setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    return out;
  };
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, width);
  new DataView(ihdr.buffer).setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", new Uint8Array(deflateSync(raw))),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out.buffer;
}

const clip = (over: Partial<PickedVideo> = {}): PickedVideo => ({
  uri: "file:///clip.mp4",
  mime: "video/mp4",
  size: 5 * 1024 * 1024,
  duration: 20,
  ...over,
});

describe("what the bucket would refuse is refused first", () => {
  it("a format the bucket does not take", () => {
    expect(shotProblem(clip({ mime: "video/x-matroska", uri: "file:///a.mkv" }))).toBe(
      "That video format isn't supported. Try MP4, WebM or MOV.",
    );
  });

  it("an unnamed type is read from the extension, as the web does", () => {
    expect(shotProblem(clip({ mime: null, uri: "file:///a.mov" }))).toBeNull();
  });

  it("over the 50 MB bucket", () => {
    expect(shotProblem(clip({ size: MAX_SHOT_MB * 1024 * 1024 + 1 }))).toBe("That's 50MB. Shots can be up to 50MB.");
    expect(shotProblem(clip({ size: MAX_SHOT_MB * 1024 * 1024 }))).toBeNull();
  });

  it("a photo is not a Shot", () => {
    expect(shotProblem(clip({ mime: "image/jpeg", uri: "file:///a.jpg" }))).toBe("A Shot is a video. Choose a video.");
  });

  it("the words are the web's, asked as it is picked", () => {
    const src = readFileSync("apps/mobile/src/create/shot.ts", "utf8");
    expect(src).toMatch(/pickProblem\(\{ type: video\.mime \?\? "", name: video\.uri, size: video\.size \?\? 0 \}, "shot"\)/);
  });

  it("under a second", () => {
    expect(shotProblem(clip({ duration: 0.5 }))).toBe("Shots need to be at least 1s.");
  });

  it("a window longer than a Shot may play", () => {
    expect(trimProblem({ start: 0, end: MAX_SHOT_SECS + 1 })).toMatch(/Trim it to 1:00 or less/);
    expect(trimProblem({ start: 0, end: MAX_SHOT_SECS })).toBeNull();
  });

  it("the stored name follows the type", () => {
    expect(extensionOf("video/quicktime")).toBe("mov");
    expect(extensionOf("video/webm")).toBe("webm");
    expect(extensionOf("video/mp4")).toBe("mp4");
  });
});

function frames(blankAt: (secs: number) => boolean, missing: (secs: number) => boolean = () => false) {
  const grabbed: number[] = [];
  const grab: GrabFrame = async (_uri, secs) => {
    grabbed.push(secs);
    if (missing(secs)) return null;
    return { uri: `frame@${secs}`, width: 1080, height: 1920 };
  };
  const rendered: { uri: string; size: { width: number; height: number }; format: string }[] = [];
  const render: Render = async (uri, size, format) => {
    rendered.push({ uri, size, format });
    const secs = Number(uri.split("@")[1]);
    if (format === "png") return solidPng(size.width, size.height, blankAt(secs) ? 0 : 128);
    return new ArrayBuffer(10);
  };
  return { grab, render, grabbed, rendered };
}

describe("the poster, chosen as the web chooses it", () => {
  it("the chosen cover, when it has something in it", async () => {
    const f = frames(() => false);
    const poster = await preparePoster({ uri: "u", duration: 20 }, 3, f.grab, f.render);
    expect(f.grabbed).toEqual([3]);
    expect(poster).not.toBeNull();
    const jpeg = f.rendered.find((r) => r.format === "jpeg")!;
    expect(jpeg.uri).toBe("frame@3");
    expect(jpeg.size.width).toBe(POSTER_WIDTH);
    expect(jpeg.size.height).toBe(1280);
  });

  it("a black frame is passed over for the next with something in it", async () => {
    const f = frames((t) => t < 5);
    await preparePoster({ uri: "u", duration: 20 }, 0, f.grab, f.render);
    expect(f.grabbed).toEqual(posterTimes(20, 0).slice(0, f.grabbed.length));
    expect(f.rendered.find((r) => r.format === "jpeg")!.uri).toBe(`frame@${f.grabbed.at(-1)}`);
    expect(f.grabbed.at(-1)).toBeGreaterThanOrEqual(5);
  });

  it("when every frame is black, the first is kept rather than none", async () => {
    const f = frames(() => true);
    const poster = await preparePoster({ uri: "u", duration: 20 }, 2, f.grab, f.render);
    expect(poster).not.toBeNull();
    expect(f.grabbed).toEqual(posterTimes(20, 2));
    expect(f.rendered.find((r) => r.format === "jpeg")!.uri).toBe("frame@2");
  });

  it("no frame at all is no poster, never a throw", async () => {
    const f = frames(() => false, () => true);
    expect(await preparePoster({ uri: "u", duration: 20 }, null, f.grab, f.render)).toBeNull();
  });

  it("the poster carries the hash the blocklist reads", async () => {
    const f = frames(() => false);
    const poster = await preparePoster({ uri: "u", duration: 20 }, 3, f.grab, f.render);
    expect(poster!.hash).toMatch(/^[0-9a-f]{16}$/);
  });
});

function fakeClient(opts: {
  blocked?: boolean;
  signedError?: string;
  posterFails?: boolean;
  insertError?: unknown;
  claimThrows?: boolean;
  commentsRefused?: "error" | "throw";
} = {}) {
  const order: string[] = [];
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const rows: Record<string, unknown>[] = [];
  const buckets: string[] = [];
  const client: ShotClient = {
    async rpc(fn, args) {
      order.push(fn);
      rpcs.push({ fn, args });
      if (fn === "claim_media" && opts.claimThrows) throw new Error("down");
      if (fn === "set_comments_off" && opts.commentsRefused === "throw") throw new Error("down");
      if (fn === "set_comments_off" && opts.commentsRefused === "error") return { data: null, error: { message: "no" } };
      return { data: fn === "check_media" ? !!opts.blocked : null, error: null };
    },
    storage: {
      from(bucket) {
        buckets.push(bucket);
        return {
          async createSignedUploadUrl(path: string) {
            order.push(`sign ${path}`);
            return opts.signedError
              ? { data: null, error: { message: opts.signedError } }
              : { data: { signedUrl: `https://signed/${path}` }, error: null };
          },
          async upload(path: string) {
            order.push(`upload ${path}`);
            return { error: opts.posterFails ? { message: "no" } : null };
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
              opts.insertError ? { data: null, error: opts.insertError } : { data: { id: "shot-1" }, error: null },
          }),
        };
      },
    }),
  };
  return { client, order, rpcs, rows, buckets };
}

function uploader(result: { ok: true } | { ok: false; error: string } = { ok: true }) {
  const calls: { url: string; uri: string; type: string }[] = [];
  const upload: UploadVideo = async (url, uri, type) => {
    calls.push({ url, uri, type });
    return result;
  };
  return { upload, calls };
}

const poster = (hash: string | null = "abcdabcdabcdabcd"): Poster => ({ bytes: new ArrayBuffer(10), hash });
let t = 0;
const now = () => 5000 + t++;

const base = (over: Record<string, unknown> = {}) => ({
  userId: "me",
  video: clip(),
  poster: poster(),
  caption: "",
  trim: { start: 0, end: 20 },
  audience: "everyone" as const,
  now,
  ...over,
});

describe("a Shot, start to finish", () => {
  it("a clip the bucket would refuse never reaches it", async () => {
    const f = fakeClient();
    const u = uploader();
    const out = await publishShot(f.client, { ...base({ video: clip({ size: 60 * 1024 * 1024 }) }), upload: u.upload });
    expect("error" in out).toBe(true);
    expect(f.order).toEqual([]);
    expect(u.calls).toHaveLength(0);
  });

  it("an over-long window never reaches it either", async () => {
    const f = fakeClient();
    const u = uploader();
    const out = await publishShot(f.client, {
      ...base({ video: clip({ duration: 120 }), trim: { start: 0, end: 90 } }),
      upload: u.upload,
    });
    expect("error" in out).toBe(true);
    expect(f.order).toEqual([]);
  });

  it("a poster that matches one taken down stops it before a byte goes up", async () => {
    const f = fakeClient({ blocked: true });
    const u = uploader();
    const out = await publishShot(f.client, { ...base(), upload: u.upload });
    expect(out).toEqual({ error: SHOT_BLOCKED_MESSAGE });
    expect(f.order).toEqual(["check_media"]);
    expect(u.calls).toHaveLength(0);
  });

  it("no poster hash is let through unchecked, as the web does", async () => {
    const f = fakeClient({ blocked: true });
    const u = uploader();
    const out = await publishShot(f.client, { ...base({ poster: poster(null) }), upload: u.upload });
    expect(out).toEqual({ ok: true, id: "shot-1" });
    expect(f.rpcs.filter((r) => r.fn === "check_media")).toHaveLength(0);
  });

  it("the clip goes to shot-media under the author's id, with its type", async () => {
    const f = fakeClient();
    const u = uploader();
    await publishShot(f.client, { ...base({ video: clip({ mime: null, uri: "file:///x.mov" }) }), upload: u.upload });
    expect(f.buckets.every((b) => b === SHOT_BUCKET)).toBe(true);
    expect(u.calls).toHaveLength(1);
    expect(u.calls[0].url).toMatch(/^https:\/\/signed\/me\/\d+\.mov$/);
    expect(u.calls[0].type).toBe("video/quicktime");
    expect(u.calls[0].uri).toBe("file:///x.mov");
  });

  it("a refused signed URL or upload writes no Shot", async () => {
    const a = fakeClient({ signedError: "new row violates row-level security policy" });
    expect(await publishShot(a.client, { ...base(), upload: uploader().upload })).toEqual({
      // 29 Dec 2026: in the web's words, not the server's.
      error: "Couldn't share your Shot. That wasn't allowed. Try signing out and back in.",
    });
    expect(a.rows).toHaveLength(0);

    const b = fakeClient();
    const out = await publishShot(b.client, { ...base(), upload: uploader({ ok: false, error: "Payload too large" }).upload });
    expect(out).toEqual({ error: "That file is too large to upload. Try a smaller one." });
    expect(b.rows).toHaveLength(0);
    expect(b.order.some((s) => s.startsWith("upload"))).toBe(false);
  });

  it("a poster that fails to upload does not cost the Shot", async () => {
    const f = fakeClient({ posterFails: true });
    const out = await publishShot(f.client, { ...base(), upload: uploader().upload });
    expect(out).toEqual({ ok: true, id: "shot-1" });
    expect(f.rows[0].poster_url).toBeNull();
    expect(f.rpcs.filter((r) => r.fn === "claim_media")).toHaveLength(0);
  });

  it("the row is the web's row", async () => {
    const f = fakeClient();
    await publishShot(f.client, {
      ...base({
        caption: "  golden #One #two #ONE #c #d #e #f #g @maya ",
        video: clip({ duration: 20.12345 }),
        trim: { start: 2, end: 12 },
      }),
      upload: uploader().upload,
    });
    const row = f.rows[0];
    expect(row.user_id).toBe("me");
    expect(row.media_url).toMatch(/^https:\/\/cdn\/me\/\d+\.mp4$/);
    expect(row.poster_url).toMatch(/^https:\/\/cdn\/me\/\d+-poster\.jpg$/);
    expect(row.caption).toBe("golden #One #two #ONE #c #d #e #f #g @maya");
    // Six at most, as the web stores them.
    expect(row.hashtags).toEqual(["one", "two", "c", "d", "e", "f"]);
    expect(row.mentions).toEqual(["maya"]);
    expect(row.duration_secs).toBe(20.123);
    expect(row.trim_start).toBe(2);
    expect(row.trim_end).toBe(12);
    expect(row.track).toBeNull();
    // Everyone is the column default and is left out (see shot-audience-row).
    expect("audience" in row).toBe(false);
  });

  it("an empty caption is null, a whole clip has no trim, and Hype buddies is written", async () => {
    const f = fakeClient();
    await publishShot(f.client, { ...base({ audience: "hypers" }), upload: uploader().upload });
    const row = f.rows[0];
    expect(row.caption).toBeNull();
    expect(row.trim_start).toBeNull();
    expect(row.trim_end).toBeNull();
    expect(row.audience).toBe("hypers");
  });

  it("the poster's hash is claimed against the new Shot, after it exists", async () => {
    const f = fakeClient();
    await publishShot(f.client, { ...base(), upload: uploader().upload });
    const claim = f.rpcs.find((r) => r.fn === "claim_media")!;
    expect(claim.args).toEqual({
      p_target_type: "shot",
      p_target_id: "shot-1",
      p_url: f.rows[0].poster_url,
      p_hash: "abcdabcdabcdabcd",
    });
    expect(f.order.indexOf("claim_media")).toBeGreaterThan(f.order.indexOf("insert"));
  });

  it("a claim that fails does not fail a Shot that is already live", async () => {
    const f = fakeClient({ claimThrows: true });
    expect(await publishShot(f.client, { ...base(), upload: uploader().upload })).toEqual({ ok: true, id: "shot-1" });
  });

  // 15 Dec 2026: the details page gained the web's Comments switch and More
  // settings, so the row and the call after it change with them.
  it("More settings go in the row only where they differ, as the web's shotSettingsRow", async () => {
    const f = fakeClient();
    await publishShot(f.client, {
      ...base({ settings: { hideHypeCount: true, hideShareCount: false, allowRehype: false } }),
      upload: uploader().upload,
    });
    expect(f.rows[0].hide_hype_count).toBe(true);
    expect(f.rows[0].allow_rehype).toBe(false);
    expect("hide_share_count" in f.rows[0]).toBe(false);
    const plain = fakeClient();
    await publishShot(plain.client, { ...base({ settings: null }), upload: uploader().upload });
    for (const col of ["hide_hype_count", "hide_share_count", "allow_rehype"]) expect(col in plain.rows[0]).toBe(false);
  });

  it("comments closed go through set_comments_off once the Shot exists, never in the row", async () => {
    const f = fakeClient();
    const out = await publishShot(f.client, { ...base({ commentsOff: true }), upload: uploader().upload });
    expect(out).toEqual({ ok: true, id: "shot-1" });
    const off = f.rpcs.find((r) => r.fn === "set_comments_off")!;
    expect(off.args).toEqual({ p_kind: "shot", p_id: "shot-1", p_off: true });
    expect(f.order.indexOf("set_comments_off")).toBeGreaterThan(f.order.indexOf("insert"));
    expect("comments_off" in f.rows[0]).toBe(false);
    const open = fakeClient();
    await publishShot(open.client, { ...base(), upload: uploader().upload });
    expect(open.rpcs.some((r) => r.fn === "set_comments_off")).toBe(false);
  });

  it("a refusal to close comments is a notice on a live Shot, not a failure", async () => {
    for (const how of ["error", "throw"] as const) {
      const f = fakeClient({ commentsRefused: how });
      const out = await publishShot(f.client, { ...base({ commentsOff: true }), upload: uploader().upload });
      expect(out).toEqual({ ok: true, id: "shot-1", notice: "Posted, but comments could not be turned off." });
    }
  });

  it("a refused insert is reported, not swallowed", async () => {
    const f = fakeClient({ insertError: { message: "permission denied for table shots" } });
    const out = await publishShot(f.client, { ...base(), upload: uploader().upload });
    expect(out).toEqual({ error: "Couldn't share your Shot. That wasn't allowed. Try signing out and back in." });
    expect(f.rpcs.filter((r) => r.fn === "claim_media")).toHaveLength(0);
  });
});

const SCREEN = "apps/mobile/app/create-shot.tsx";
const CAMERA = "apps/mobile/app/create/index.tsx";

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
  const src = code(SCREEN);
  const post = src.slice(src.indexOf("const post = useCallback"), src.indexOf('if (stage.kind === "picking")'));

  it("posts through publishShot with the poster prepared first", () => {
    expect(post).toMatch(/await preparePoster\(video, coverTime, grab, render\)/);
    expect(post).toMatch(/await publishShot\(/);
    expect(post, "the screen writes Shots itself").not.toMatch(/\.from\("shots"\)|\.upload\(/);
  });

  it("every failure returns to the caption with the clip kept", () => {
    const errorPath = post.slice(post.indexOf('if ("error" in result)'), post.indexOf('router.replace("/shots")'));
    expect(errorPath).toMatch(/setError\(result\.error\)/);
    expect(errorPath).toMatch(/setStage\(\{ kind: "caption", video \}\)/);
    expect(post.slice(post.indexOf("} catch (e)"))).toMatch(/setStage\(\{ kind: "caption", video \}\)/);
  });

  it("posting goes to the Shots tab with replace, so back cannot post it twice", () => {
    expect(post).toMatch(/router\.replace\("\/shots"\)/);
  });

  it("the clip streams from disk with the headers supabase-js sends", () => {
    const up = src.slice(src.indexOf("const uploadVideo: UploadVideo"), src.indexOf("type Stage"));
    expect(up).toMatch(/FileSystem\.uploadAsync\(signedUrl, uri,/);
    expect(up).toMatch(/httpMethod: "PUT"/);
    expect(up).toMatch(/FileSystemUploadType\.BINARY_CONTENT/);
    expect(up).toMatch(/"x-upsert": "false"/);
    expect(up).toMatch(/"content-type": contentType/);
  });

  it("the gallery offers videos only, and a clip is checked as it is picked", () => {
    // 14 Dec 2026: the check moved into accept(), which a clip handed over
    // by the create screen goes through too; ms -> s moved to fromAsset.
    const pick = src.slice(src.indexOf("const pick = useCallback"), src.indexOf("useEffect(() => {\n    if (handed) return;"));
    const accept = src.slice(src.indexOf("const accept = useCallback"), src.indexOf("const pick = useCallback"));
    expect(pick).toMatch(/mediaTypes: \["videos"\]/);
    expect(pick).toMatch(/const h = fromAsset\(asset\);\s*accept\(/);
    expect(accept).toMatch(/const problem = shotProblem\(video\);\s*if \(problem\) \{/);
    expect(accept).toMatch(/setStage\(\{ kind: "edit", video \}\)/);
  });

  it("a seventh hashtag is refused as it is typed", () => {
    const onCaption = src.slice(src.indexOf("const onCaption"), src.indexOf("const post = useCallback"));
    expect(onCaption).toMatch(/acceptCaptionEdit\(prev, next\)/);
    expect(src).toMatch(/onChangeText=\{onCaption\}/);
  });

  it("Next refuses a window longer than a Shot", () => {
    const next = src.slice(src.indexOf("onNext={async () => {"), src.indexOf("error={error}"));
    expect(next).toMatch(/trimProblem\(trim\)/);
  });

  it("and the camera screen leads to it", () => {
    // 14 Dec: the camera is the Create screen's (app/create/index.tsx), as
    // on the web; the post composer no longer has one.
    // 16 Dec 2026: a Show also carries on an Add yours's collab id, if it came with one.
    // 18 Dec 2026: a Shot also carries the song chosen on the camera (tests/mobile-shot-songs).
    expect(code(CAMERA)).toMatch(/if \(mode === "show"\) \{\s*router\.push\(\{ pathname: "\/create-show", params: \{ \.\.\.toParams\(h\), \.\.\.\(collab \? \{ collab \} : \{\}\) \} \}\);\s*return;\s*\}\s*router\.push\(\{ pathname: "\/create-shot", params: \{ \.\.\.toParams\(h\), \.\.\.\(track \? \{ sound: soundToParam\(track\) \} : \{\}\) \} \}\);/);
  });
});

/*
 * 24 Dec 2026, defect: a Shot whose row was refused left its clip and
 * poster in shot-media with nothing pointing at them. The web's upload
 * path hands them to /api/media/release (discardUploaded); the phone did
 * nothing, on the reasoning that the endpoint took only a browser cookie,
 * which stopped being true when it learned to take the phone's token.
 */
describe("a Shot that fails after uploading leaves nothing behind", () => {
  it("a refused row releases the clip and the poster", async () => {
    const f = fakeClient({ insertError: { message: "refused" } });
    const released: unknown[] = [];
    const out = await publishShot(f.client, {
      ...base(),
      upload: uploader().upload,
      release: (files) => released.push(...files),
    });
    expect("error" in out).toBe(true);
    expect(released).toHaveLength(2);
    expect(released[0]).toEqual({ bucket: "shot-media", path: expect.stringMatching(/^me\/\d+\.\w+$/) });
    expect(released[1]).toEqual({ bucket: "shot-media", path: expect.stringMatching(/^me\/\d+-poster\.jpg$/) });
  });

  it("a posted Shot releases nothing", async () => {
    const f = fakeClient();
    const released: unknown[] = [];
    await publishShot(f.client, { ...base(), upload: uploader().upload, release: (files) => released.push(...files) });
    expect(released).toHaveLength(0);
  });
});

describe("the create screens hand failed uploads to the site", () => {
  const strip = (p: string) =>
    readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  for (const [screen, fn] of [
    ["apps/mobile/app/create-shot.tsx", "publishShot"],
    ["apps/mobile/app/create-show.tsx", "publishPhoneShow"],
    ["apps/mobile/app/create/post.tsx", "publishPost"],
  ] as const) {
    it(`${screen} passes giveBackUploads to ${fn}`, () => {
      const src = strip(screen);
      const call = src.slice(src.indexOf(`await ${fn}(`), src.indexOf("});", src.indexOf(`await ${fn}(`)));
      expect(call).toMatch(/\brelease: giveBackUploads,/);
    });
  }

  it("giveBackUploads sends the files with the phone's token", () => {
    const src = strip("apps/mobile/src/media/give-back.ts");
    expect(src).toMatch(/token = session\?\.access_token \?\? null;/);
    expect(src).toMatch(/releaseOnServer\(\{ fetch: \(url, init\) => fetch\(url, init\), origin: siteOrigin\(\), token, files \}\)/);
  });
});
