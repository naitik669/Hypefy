import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { VIDEO_MAX_MB, documentOf, sendChatVideo, videoProblem, type PickedClip } from "../apps/mobile/src/messages/files";
import { SEND_FAILED, UPLOAD_FAILED } from "../apps/mobile/src/messages/send-photo";
import { drawnAs, mediaBox } from "../apps/mobile/src/messages/media";
import { MEDIA_W } from "@hypefy/core/chat-media";
import { attachmentSize } from "@hypefy/core/chat-shared";

/**
 * Files and videos in a phone chat (24 Dec 2026). The phone wrote "Sent a
 * document — open it on the web" and could send photos only.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import[\s\S]*?;$/gm, "");
}

const BASE = "https://p.supabase.co/storage/v1/object/public/chat-media/";
const mp4: PickedClip = { uri: "file:///c.mp4", width: 720, height: 1280, mime: "video/mp4", size: 4_000_000 };

function harness(opts: { sign?: unknown; upload?: string; send?: unknown; note?: unknown } = {}) {
  const paths: string[] = [];
  const uploads: unknown[][] = [];
  const rpcs: Record<string, unknown>[] = [];
  const run = (clip: PickedClip = mp4, caption = "", replyToId: string | null = null) =>
    sendChatVideo({
      client: {
        rpc: async (_fn, args) => {
          rpcs.push(args);
          const error = (args.p_kind === "text" ? opts.note : opts.send) as { message: string } | undefined;
          return { data: error ? null : { id: "m" }, error: error ?? null };
        },
      },
      bucket: {
        createSignedUploadUrl: async (path) => {
          paths.push(path);
          return { data: opts.sign ? null : { signedUrl: "https://signed" }, error: opts.sign ?? null };
        },
        getPublicUrl: (path) => ({ data: { publicUrl: BASE + path } }),
      },
      upload: async (...a) => {
        uploads.push(a);
        return opts.upload ? { ok: false, error: opts.upload } : { ok: true };
      },
      newId: () => "id-1",
      userId: "me",
      conversationId: "conv",
      clip,
      caption,
      replyToId,
    });
  return { run, paths, uploads, rpcs };
}

describe("one video into a chat", () => {
  it("streams the clip into your folder, then sends it with its shape", async () => {
    const h = harness();
    expect(await h.run()).toEqual({ ok: true, captionFailed: false });
    expect(h.paths).toEqual(["me/id-1-0.mp4"]);
    expect(h.uploads).toEqual([["https://signed", "file:///c.mp4", "video/mp4"]]);
    expect(h.rpcs).toEqual([
      { p_conversation_id: "conv", p_body: `${BASE}me/id-1-0.mp4`, p_kind: "video", p_metadata: { w: 720, h: 1280 } },
    ]);
  });

  it("answers the message you were replying to, and sends the caption after it", async () => {
    const h = harness();
    await h.run(mp4, "  look  ", "r1");
    expect(h.rpcs[0].p_reply_to_id).toBe("r1");
    expect(h.rpcs[1]).toEqual({ p_conversation_id: "conv", p_body: "look", p_kind: "text" });
  });

  it("names a QuickTime clip as one, and sends no shape it does not know", async () => {
    const h = harness();
    await h.run({ ...mp4, uri: "file:///c.mov", mime: "video/quicktime", width: 0, height: 0 });
    expect(h.paths).toEqual(["me/id-1-0.mov"]);
    expect(h.uploads[0][2]).toBe("video/quicktime");
    expect(h.rpcs[0].p_metadata).toEqual({});
  });

  it("sends no message when the clip did not land", async () => {
    for (const opts of [{ sign: { message: "no" } }, { upload: "413" }]) {
      const h = harness(opts);
      expect(await h.run()).toEqual({ ok: false, error: UPLOAD_FAILED });
      expect(h.rpcs).toEqual([]);
    }
  });

  it("says so when the message is refused, and when only the caption is", async () => {
    const refused = harness({ send: { message: "x" } });
    expect(await refused.run(mp4, "words")).toEqual({ ok: false, error: SEND_FAILED });
    expect(refused.rpcs).toHaveLength(1);
    expect(await harness({ note: { message: "x" } }).run(mp4, "words")).toEqual({ ok: true, captionFailed: true });
  });

  it("refuses what the bucket would, in the web's words, before uploading", async () => {
    expect(VIDEO_MAX_MB).toBe(50);
    const big = { ...mp4, size: 50 * 1024 * 1024 + 1 };
    expect(videoProblem(big)).toBe("Video is too large (max 50MB).");
    expect(videoProblem({ ...mp4, size: 50 * 1024 * 1024 })).toBeNull();
    expect(videoProblem({ ...mp4, size: null })).toBeNull();
    expect(videoProblem({ ...mp4, mime: "video/3gpp" })).toBe("That video format isn't supported.");
    const h = harness();
    expect((await h.run(big)).ok).toBe(false);
    expect(h.paths).toEqual([]);
    expect(readFileSync("src/components/messages/RealChatView.tsx", "utf8")).toMatch(/const maxMb = isVideo \? 50 : 10;/);
  });
});

describe("a file or a video in the thread", () => {
  const msg = (kind: string, body: string | null, metadata: unknown = null, is_unsent = false) => drawnAs({ id: "m", kind, body, is_unsent, metadata });

  it("reads a file's name and size, and falls back to the bare link of an old one", () => {
    expect(documentOf('{"url":"https://a/b.pdf","name":"CV.pdf","size":2048}')).toEqual({ url: "https://a/b.pdf", name: "CV.pdf", size: 2048 });
    expect(documentOf("https://a/b.pdf")).toEqual({ url: "https://a/b.pdf", name: "Document" });
    expect(documentOf('{"url":"https://a/b.pdf"}')).toEqual({ url: "https://a/b.pdf", name: "Document", size: undefined });
    expect(documentOf(null)).toBeNull();
    expect([attachmentSize(500), attachmentSize(2048), attachmentSize(1_340_000)]).toEqual(["500 B", "2 KB", "1.3 MB"]);
  });

  it("draws both, and neither once unsent", () => {
    expect(msg("video", "https://a/v.mp4", { w: 720, h: 1280 })).toEqual({ as: "video", url: "https://a/v.mp4", size: { w: 720, h: 1280 } });
    expect(msg("document", '{"url":"https://a/b.pdf","name":"CV.pdf"}')).toMatchObject({ as: "document", doc: { name: "CV.pdf" } });
    expect(msg("video", "https://a/v.mp4", null, true)).toBeNull();
    expect(msg("document", "https://a/b.pdf", null, true)).toBeNull();
    // A video fills the web's width even when it is smaller.
    expect(mediaBox("video", { w: 100, h: 50 })).toEqual({ width: MEDIA_W, height: MEDIA_W / 2 });
  });

  it("the bubbles are used, and a file opens by its signed link only", () => {
    const thread = code("apps/mobile/app/messages/[id].tsx");
    const bubbles = code("apps/mobile/src/messages/FileBubbles.tsx");
    expect(thread).toMatch(/if \(drawn\?\.as === "video"\) return <VideoBubble url=\{drawn\.url\} size=\{drawn\.size\}/);
    expect(thread).toMatch(/if \(drawn\?\.as === "document"\) return <DocumentBubble doc=\{drawn\.doc\} mine=\{mine\}/);
    expect(bubbles).toMatch(/const src = useLoadable\(doc\.url\);/);
    expect(bubbles).toMatch(/if \(src\) Linking\.openURL\(src\)\.catch\(/);
    expect(bubbles).not.toMatch(/openURL\(doc\.url\)/);
  });
});

describe("the composer", () => {
  const thread = code("apps/mobile/app/messages/[id].tsx");
  const part = thread.slice(thread.indexOf("if (clip) {"), thread.indexOf("const body = draft.trim();"));

  it("holds a photo or a video, never both", () => {
    expect(thread).toMatch(/if \(a\.type !== "video"\) \{\s*setClip\(null\);\s*setPhoto\(/);
    expect(thread).toMatch(/if \(problem\) return;\s*setPhoto\(null\);\s*setClip\(video\);/);
  });

  it("sends the video with the draft and the reply, and keeps everything on a failure", () => {
    expect(part).toMatch(/await sendChatVideo\(\{/);
    expect(part).toMatch(/caption: draft,\s*replyToId: replyTo\?\.id \?\? null,/);
    expect(part).toMatch(/if \(!result\.ok\) \{\s*setSendError\(result\.error\);\s*return;\s*\}\s*setClip\(null\);\s*setReplyTo\(null\);/);
  });
});
