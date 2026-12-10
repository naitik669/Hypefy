import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { putObject, progressBucket, type XhrLike, type PutDeps } from "@/lib/storage-put";
import { UploadCancelled, isCancelled, uploadFailureMessage } from "@/lib/upload-error";
import { inFlightPercent, storedPercent } from "@/lib/upload-progress";

/**
 * Uploads that report their bytes and stop when told to.
 *
 * storage.upload() is a fetch: no progress while the body is in flight and no
 * way to stop it. So the bar was a timer, and Cancel on a Shot let the whole
 * clip go up before deleting it. putObject sends the same request through
 * XMLHttpRequest, which has both. These drive it with a fake request.
 */

type Sent = { method: string; url: string; headers: Record<string, string>; body: FormData | null; aborted: boolean };

function fakeXhr() {
  const sent: Sent = { method: "", url: "", headers: {}, body: null, aborted: false };
  const xhr: XhrLike = {
    open(method, url) {
      sent.method = method;
      sent.url = url;
    },
    setRequestHeader(name, value) {
      sent.headers[name] = value;
    },
    send(body) {
      sent.body = body;
    },
    abort() {
      sent.aborted = true;
      xhr.onabort?.();
    },
    status: 0,
    responseText: "",
    upload: { onprogress: null },
    onload: null,
    onerror: null,
    onabort: null,
  };
  return { xhr, sent };
}

function deps(xhr: XhrLike, token: string | null = "user-token"): PutDeps {
  return { baseUrl: "https://p.supabase.co", apiKey: "anon-key", getToken: async () => token, makeXhr: () => xhr };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const blob = (n: number, type = "video/mp4") => new Blob([new Uint8Array(n)], { type });

describe("putObject sends the request storage.upload() sends", () => {
  it("POST to the object path, with the person's token, the key and no upsert", async () => {
    const { xhr, sent } = fakeXhr();
    const p = putObject(deps(xhr), { bucket: "shot-media", path: "u1/123.mp4", body: blob(10) });
    await flush();
    expect(sent.method).toBe("POST");
    expect(sent.url).toBe("https://p.supabase.co/storage/v1/object/shot-media/u1/123.mp4");
    expect(sent.headers).toEqual({ authorization: "Bearer user-token", apikey: "anon-key", "x-upsert": "false" });
    xhr.status = 200;
    xhr.onload!();
    expect(await p).toEqual({ error: null });
  });

  it("the body is multipart: cacheControl, then the file under an empty name", async () => {
    const { xhr, sent } = fakeXhr();
    const file = blob(10);
    void putObject(deps(xhr), { bucket: "b", path: "x", body: file });
    await flush();
    const entries = [...sent.body!.entries()];
    expect(entries.map(([k]) => k)).toEqual(["cacheControl", ""]);
    expect(entries[0][1]).toBe("3600");
    expect((entries[1][1] as Blob).size).toBe(10);
  });

  it("signed out, the key stands in for the token, as supabase-js does", async () => {
    const { xhr, sent } = fakeXhr();
    void putObject(deps(xhr, null), { bucket: "b", path: "x", body: blob(1) });
    await flush();
    expect(sent.headers.authorization).toBe("Bearer anon-key");
  });
});

describe("what comes back", () => {
  it("a refusal carries the server's own message and status", async () => {
    const { xhr } = fakeXhr();
    const p = putObject(deps(xhr), { bucket: "b", path: "x", body: blob(1) });
    await flush();
    xhr.status = 413;
    xhr.responseText = JSON.stringify({ statusCode: "413", error: "Payload too large", message: "The object exceeded the maximum allowed size" });
    xhr.onload!();
    const { error } = await p;
    expect(error).toEqual({ message: "The object exceeded the maximum allowed size", error: "Payload too large", statusCode: "413" });
    expect(uploadFailureMessage(error, "Shot")).toBe("That file is too large to upload. Try a smaller one.");
  });

  it("a body that isn't JSON still fails, with the status", async () => {
    const { xhr } = fakeXhr();
    const p = putObject(deps(xhr), { bucket: "b", path: "x", body: blob(1) });
    await flush();
    xhr.status = 502;
    xhr.responseText = "<html>bad gateway</html>";
    xhr.onload!();
    expect((await p).error).toEqual({ message: "Upload failed (502)", statusCode: 502 });
  });

  it("no connection reads as no connection, the way the fetch failure did", async () => {
    const { xhr } = fakeXhr();
    const p = putObject(deps(xhr), { bucket: "b", path: "x", body: blob(1) });
    await flush();
    xhr.onerror!();
    const { error } = await p;
    expect(uploadFailureMessage(error, "post")).toBe("Couldn't reach Hypefy. Check your connection and try again.");
  });
});

describe("progress", () => {
  it("reports bytes as they go, never past the total", async () => {
    const { xhr } = fakeXhr();
    const seen: [number, number][] = [];
    const p = putObject(deps(xhr), { bucket: "b", path: "x", body: blob(1000), onProgress: (s, t) => seen.push([s, t]) });
    await flush();
    xhr.upload.onprogress!({ loaded: 250, total: 1200, lengthComputable: true });
    xhr.upload.onprogress!({ loaded: 1300, total: 1200, lengthComputable: true });
    xhr.upload.onprogress!({ loaded: 400, total: 0, lengthComputable: false });
    expect(seen).toEqual([[250, 1200], [1200, 1200], [400, 1000]]);
    xhr.status = 200;
    xhr.onload!();
    await p;
  });

  it("a bucket counts on across its uploads, so a photo after its grid copy doesn't restart the bar", async () => {
    const reqs: ReturnType<typeof fakeXhr>[] = [];
    const d: PutDeps = { ...deps(fakeXhr().xhr), makeXhr: () => { const f = fakeXhr(); reqs.push(f); return f.xhr; } };
    const bytes: number[] = [];
    const bucket = progressBucket(d, "post-images", (p) => `https://cdn/${p}`, { onBytes: (n) => bytes.push(n) });

    const first = bucket.upload("u/a-thumb.jpg", blob(100, "image/jpeg"));
    await flush();
    reqs[0].xhr.upload.onprogress!({ loaded: 50, total: 100, lengthComputable: true });
    reqs[0].xhr.status = 200;
    reqs[0].xhr.onload!();
    await first;

    const second = bucket.upload("u/a.jpg", blob(900, "image/jpeg"));
    await flush();
    reqs[1].xhr.upload.onprogress!({ loaded: 300, total: 900, lengthComputable: true });
    reqs[1].xhr.status = 200;
    reqs[1].xhr.onload!();
    await second;

    expect(bytes).toEqual([50, 100, 400, 1000]);
    expect(bucket.getPublicUrl("u/a.jpg").data.publicUrl).toBe("https://cdn/u/a.jpg");
  });

  it("a failed upload is not counted as sent", async () => {
    const { xhr } = fakeXhr();
    const bytes: number[] = [];
    const bucket = progressBucket(deps(xhr), "b", (p) => p, { onBytes: (n) => bytes.push(n) });
    const p = bucket.upload("x", blob(500));
    await flush();
    xhr.status = 400;
    xhr.responseText = "{}";
    xhr.onload!();
    await p;
    expect(bytes).toEqual([]);
  });

  it("the bar sits between this file's milestone and the next, by the bytes sent", () => {
    const sizes = [100, 300];
    expect(inFlightPercent(sizes, 1, 0)).toBe(storedPercent(sizes, 1));
    expect(inFlightPercent(sizes, 1, 1)).toBe(storedPercent(sizes, 2));
    expect(inFlightPercent(sizes, 1, 0.5)).toBeCloseTo((storedPercent(sizes, 1) + storedPercent(sizes, 2)) / 2);
    // Multipart framing makes the sent count run a little past the file.
    expect(inFlightPercent(sizes, 1, 1.3)).toBe(storedPercent(sizes, 2));
    expect(inFlightPercent(sizes, 0, -1)).toBe(storedPercent(sizes, 0));
    expect(inFlightPercent(sizes, 0, NaN)).toBe(storedPercent(sizes, 0));
  });
});

describe("cancelling mid-file", () => {
  it("stops the bytes and unwinds as a cancel", async () => {
    const { xhr, sent } = fakeXhr();
    const ctl = new AbortController();
    const p = putObject(deps(xhr), { bucket: "b", path: "x", body: blob(10), signal: ctl.signal });
    await flush();
    ctl.abort();
    expect(sent.aborted).toBe(true);
    await expect(p).rejects.toBeInstanceOf(UploadCancelled);
  });

  it("cancelled before it starts, nothing is sent", async () => {
    const { xhr, sent } = fakeXhr();
    const ctl = new AbortController();
    ctl.abort();
    const err = await putObject(deps(xhr), { bucket: "b", path: "x", body: blob(1), signal: ctl.signal }).catch((e) => e);
    expect(isCancelled(err)).toBe(true);
    expect(sent.method).toBe("");
  });

  it("cancelled while the token is being read, nothing is sent", async () => {
    const { xhr, sent } = fakeXhr();
    const ctl = new AbortController();
    const d: PutDeps = { ...deps(xhr), getToken: async () => { ctl.abort(); return "t"; } };
    const err = await putObject(d, { bucket: "b", path: "x", body: blob(1), signal: ctl.signal }).catch((e) => e);
    expect(isCancelled(err)).toBe(true);
    expect(sent.method).toBe("");
  });
});

/** Source without comments or imports, so neither can satisfy a check. */
const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import[\s\S]*?;$/gm, "");

describe("the uploader uses it", () => {
  const up = code("src/components/upload/UploadProvider.tsx");

  it("Cancel aborts the request in flight", () => {
    const fn = up.slice(up.indexOf("const cancelUpload = useCallback"));
    expect(fn.slice(0, 200)).toContain("abort.current?.abort();");
  });

  it("each upload gets a fresh controller, since an aborted one stays aborted", () => {
    expect(up.match(/abort\.current = new AbortController\(\);/g) ?? []).toHaveLength(2);
  });

  it("the buckets it uploads through carry that controller's signal", () => {
    const fn = up.slice(up.indexOf("const bucketFor ="));
    expect(fn.slice(0, 300)).toContain("signal: abort.current?.signal");
  });

  it("nothing uploads through storage.upload() any more", () => {
    expect(up).not.toMatch(/supabase\.storage\s*\.from\([^)]*\)\s*\.upload\(/);
  });

  it("the big files are metered: post clips, post photos and the Shot clip", () => {
    expect(up).toContain('bucketFor("post-videos", { sizes, index: i, expected: pick.file.size })');
    expect(up).toContain('bucket: bucketFor("post-images", { sizes, index: i, expected: shrunk.size })');
    expect(up).toContain('bucketFor("shot-media", { sizes, index: 0, expected: a.file.size })');
  });

  it("and the bar follows the bytes", () => {
    const fn = up.slice(up.indexOf("const bucketFor ="));
    expect(fn.slice(0, 700)).toContain("setProgress(inFlightPercent(meter.sizes, meter.index, fraction));");
  });
});
