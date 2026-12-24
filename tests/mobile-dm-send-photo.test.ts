import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  CAPTION_FAILED,
  CHAT_PHOTO_MAX_EDGE,
  SEND_FAILED,
  UPLOAD_FAILED,
  sendChatPhoto,
} from "../apps/mobile/src/messages/send-photo";
import { ALBUM_PHOTO_MAX_EDGE } from "@/lib/chat-album-upload";
import { parseChatMediaUrl } from "@hypefy/core/chat-media";
import { UPLOAD_QUALITY } from "@hypefy/core/upload-size";

/**
 * Sending one photo in a chat from the phone, as the web's sendMedia sends
 * a single picked photo.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

const BASE = "https://p.supabase.co/storage/v1/object/public/chat-media/";

function harness(opts: { upload?: { message: string } | null; send?: { message: string } | null; note?: { message: string } | null; bytes?: number } = {}) {
  const uploads: { path: string; size: number; options: unknown }[] = [];
  const rpcs: Record<string, unknown>[] = [];
  const renders: unknown[][] = [];
  const bucket = {
    upload: vi.fn(async (path: string, body: ArrayBuffer, options: unknown) => {
      uploads.push({ path, size: body.byteLength, options });
      return { error: opts.upload ?? null };
    }),
    getPublicUrl: (path: string) => ({ data: { publicUrl: BASE + path } }),
  };
  const client = {
    rpc: vi.fn(async (_fn: string, args: Record<string, unknown>) => {
      rpcs.push(args);
      const err = args.p_kind === "text" ? opts.note ?? null : opts.send ?? null;
      return { data: err ? null : { id: "m" }, error: err };
    }),
  };
  const render = vi.fn(async (...a: unknown[]) => {
    renders.push(a);
    return new ArrayBuffer(opts.bytes ?? 1234);
  });
  const run = (caption = "", photo = { uri: "file:///p.heic", width: 4000, height: 3000 }, replyToId: string | null = null) =>
    sendChatPhoto({ client, bucket, render, newId: () => "11111111-2222-4333-8444-555555555555", userId: "me", conversationId: "conv", photo, caption, replyToId });
  return { run, uploads, rpcs, renders, client };
}

describe("one photo into a chat", () => {
  it("is redrawn to the web's chat size as a JPEG at the web's quality", async () => {
    expect(CHAT_PHOTO_MAX_EDGE).toBe(ALBUM_PHOTO_MAX_EDGE);
    const h = harness();
    await h.run();
    expect(h.renders[0]).toEqual(["file:///p.heic", { width: 1600, height: 1200 }, "jpeg", UPLOAD_QUALITY]);
  });

  it("goes to chat-media in your folder under an unguessable name, as bytes", async () => {
    const h = harness();
    await h.run();
    expect(h.uploads).toEqual([
      { path: "me/11111111-2222-4333-8444-555555555555-0.jpg", size: 1234, options: { contentType: "image/jpeg", upsert: false } },
    ]);
  });

  it("is sent as an image whose body is a chat-media URL the thread signs, with its size", async () => {
    const h = harness();
    expect(await h.run()).toEqual({ ok: true, captionFailed: false });
    expect(h.rpcs).toEqual([
      {
        p_conversation_id: "conv",
        p_body: BASE + "me/11111111-2222-4333-8444-555555555555-0.jpg",
        p_kind: "image",
        p_metadata: { w: 1600, h: 1200 },
      },
    ]);
    expect(parseChatMediaUrl(String(h.rpcs[0].p_body))).toEqual({ bucket: "chat-media", path: "me/11111111-2222-4333-8444-555555555555-0.jpg" });
  });

  it("a caption follows as its own text, trimmed; none is sent when blank", async () => {
    const h = harness();
    await h.run("  look  ");
    expect(h.rpcs[1]).toEqual({ p_conversation_id: "conv", p_body: "look", p_kind: "text" });
    const blank = harness();
    await blank.run("   ");
    expect(blank.rpcs).toHaveLength(1);
  });

  it("a refused upload sends nothing and says so in the web's words", async () => {
    const h = harness({ upload: { message: "denied" } });
    expect(await h.run("hi")).toEqual({ ok: false, error: UPLOAD_FAILED });
    expect(h.client.rpc).not.toHaveBeenCalled();
    const empty = harness({ bytes: 0 });
    expect(await empty.run()).toEqual({ ok: false, error: UPLOAD_FAILED });
    expect(empty.uploads).toHaveLength(0);
  });

  it("a refused message is said, and the caption is not sent alone", async () => {
    const h = harness({ send: { message: "blocked" } });
    expect(await h.run("hi")).toEqual({ ok: false, error: SEND_FAILED });
    expect(h.rpcs).toHaveLength(1);
  });

  it("a refused caption after the photo went is not a failed photo", async () => {
    const h = harness({ note: { message: "slow down" } });
    expect(await h.run("hi")).toEqual({ ok: true, captionFailed: true });
  });

  it("a photo with no size is refused before anything is drawn", async () => {
    const h = harness();
    expect(await h.run("", { uri: "x", width: 0, height: 0 })).toEqual({ ok: false, error: UPLOAD_FAILED });
    expect(h.renders).toHaveLength(0);
  });
});

describe("a photo sent as a reply", () => {
  it("answers the message you were replying to; the caption does not", async () => {
    const h = harness();
    await h.run("words", undefined, "r1");
    expect(h.rpcs[0]).toMatchObject({ p_kind: "image", p_reply_to_id: "r1" });
    expect(h.rpcs[1]).not.toHaveProperty("p_reply_to_id");
    const plain = harness();
    await plain.run();
    expect(plain.rpcs[0]).not.toHaveProperty("p_reply_to_id");
  });

  it("the thread hands over the reply, and lets go of it once the photo is sent", () => {
    const thread = code("apps/mobile/app/messages/[id].tsx");
    const part = thread.slice(thread.indexOf("await sendChatPhoto({"), thread.indexOf("if (clip) {"));
    expect(part).toMatch(/replyToId: replyTo\?\.id \?\? null,/);
    expect(part).toMatch(/setPhoto\(null\);\s*setReplyTo\(null\);/);
  });
});

describe("the composer", () => {
  const THREAD = code("apps/mobile/app/messages/[id].tsx");

  it("The clip opens the gallery for one photo or video; Send carries it with the draft as caption", () => {
    expect(THREAD).toMatch(/launchImageLibraryAsync\(\{ mediaTypes: \["images", "videos"\], quality: 1 \}\)/);
    expect(THREAD).toMatch(/bucket: supabase\.storage\.from\("chat-media"\)/);
    expect(THREAD).toMatch(/newId: \(\) => uuid\.v4\(\)/);
    expect(THREAD).toMatch(/caption: draft,/);
  });

  it("a failure keeps the photo and the words; a refused caption keeps only the words", () => {
    const send = THREAD.slice(THREAD.indexOf("const send = useCallback"));
    const photoPart = send.slice(0, send.indexOf("if (clip) {"));
    expect(photoPart).toMatch(/if \(!result\.ok\) \{\s*setSendError\(result\.error\);\s*return;\s*\}\s*setPhoto\(null\);/);
    expect(photoPart).toMatch(/if \(result\.captionFailed\) setSendError\(CAPTION_FAILED\);\s*else setDraft\(""\);/);
  });
});
