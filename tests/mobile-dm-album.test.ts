import { describe, expect, it } from "vitest";
import { parseAlbum } from "@hypefy/core/chat-album";
import {
  FOLDER_CAPTION_FAILED,
  FOLDER_UPLOAD_FAILED,
  TOO_MANY,
  addPicks,
  sendPicks,
  type ChatPick,
} from "../apps/mobile/src/messages/send-media";
import { CAPTION_FAILED, SEND_FAILED } from "../apps/mobile/src/messages/send-photo";

/** Several photos and videos at once in a phone chat, as the web's folder. */

const photo = (n: number | string): ChatPick => ({ type: "image", photo: { uri: `file:///${n}.jpg`, width: 800, height: 600 } });
const clip = (n: number | string, size = 1000): ChatPick => ({
  type: "video",
  clip: { uri: `file:///${n}.mp4`, width: 720, height: 1280, mime: "video/mp4", size },
});
const BASE = "https://p/chat-media/";

function harness(opts: { failOnce?: string[]; refuse?: string[] } = {}) {
  const failing = new Set(opts.failOnce ?? []);
  const stored: string[] = [];
  const rpcs: Record<string, unknown>[] = [];
  let ids = 0;
  let running = 0;
  let most = 0;
  const run = (picks: ChatPick[], caption = "", replyToId: string | null = null) =>
    sendPicks({
      client: {
        rpc: async (_fn, args) => {
          rpcs.push(args);
          const no = opts.refuse?.includes(String(args.p_kind));
          return { data: no ? null : { id: "m" }, error: no ? { message: "no" } : null };
        },
      },
      bucket: {
        upload: async (path: string) => {
          stored.push(path);
          return { error: null };
        },
        createSignedUploadUrl: async (path: string) => {
          stored.push(path);
          return { data: { signedUrl: "s" }, error: null };
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: BASE + path } }),
      },
      render: async (uri) => {
        running++;
        most = Math.max(most, running);
        await new Promise((r) => setTimeout(r, 1));
        running--;
        if (failing.delete(uri)) throw new Error("decode");
        return new ArrayBuffer(8);
      },
      upload: async () => ({ ok: true }) as never,
      newId: () => `id${++ids}`,
      userId: "me",
      conversationId: "conv",
      picks,
      caption,
      replyToId,
    });
  return { run, stored, rpcs, most: () => most };
}

describe("sending a folder", () => {
  it("goes as one album message, in the order picked, with the words on it", async () => {
    const h = harness();
    expect(await h.run([photo("a"), clip("b"), photo("c")], "  Goa  ", "r1")).toEqual({ ok: true, error: null });
    expect(h.rpcs).toHaveLength(1);
    expect(h.rpcs[0]).toMatchObject({ p_conversation_id: "conv", p_kind: "album", p_reply_to_id: "r1" });
    const album = parseAlbum(String(h.rpcs[0].p_body));
    expect(album?.caption).toBe("Goa");
    expect(album?.items.map((i) => i.type)).toEqual(["image", "video", "image"]);
    expect(album?.items.map((i) => i.url.replace(/.*-/, ""))).toEqual(["0.jpg", "1.mp4", "2.jpg"]);
    expect(h.stored.every((p) => p.startsWith("me/id"))).toBe(true);
  });

  it("answers nothing when nothing was being answered, and uploads two at a time", async () => {
    const h = harness();
    await h.run([1, 2, 3, 4, 5].map(photo));
    expect(h.rpcs[0]).not.toHaveProperty("p_reply_to_id");
    expect(h.most()).toBe(2);
  });

  it("sends nothing while one is missing, and then uploads only that one", async () => {
    const h = harness({ failOnce: ["file:///b.jpg"] });
    const picks = [photo("a"), photo("b"), photo("c")];
    expect(await h.run(picks)).toEqual({ ok: false, error: FOLDER_UPLOAD_FAILED });
    expect(h.rpcs).toEqual([]);
    expect(h.stored).toHaveLength(2);
    expect(await h.run(picks)).toEqual({ ok: true, error: null });
    expect(h.stored).toHaveLength(3);
    expect(parseAlbum(String(h.rpcs[0].p_body))?.items).toHaveLength(3);
  });

  it("does not cut words too long for a folder: they follow it", async () => {
    const forty = "x".repeat(40);
    const fits = harness();
    await fits.run([photo(1), photo(2)], forty);
    expect(fits.rpcs).toHaveLength(1);
    expect(parseAlbum(String(fits.rpcs[0].p_body))?.caption).toBe(forty);

    const h = harness();
    await h.run([photo(1), photo(2)], forty + "y", "r1");
    expect(parseAlbum(String(h.rpcs[0].p_body))?.caption).toBe("");
    expect(h.rpcs[1]).toEqual({ p_conversation_id: "conv", p_body: forty + "y", p_kind: "text" });

    const lost = harness({ refuse: ["text"] });
    expect(await lost.run([photo(1), photo(2)], forty + "y")).toEqual({ ok: true, error: FOLDER_CAPTION_FAILED });
  });

  it("says a refused folder was not sent, and sends no words without it", async () => {
    const h = harness({ refuse: ["album"] });
    expect(await h.run([photo(1), photo(2)], "z".repeat(60))).toEqual({ ok: false, error: SEND_FAILED });
    expect(h.rpcs).toHaveLength(1);
  });
});

describe("one on its own", () => {
  it("still goes as a photo or a video, with its words after it", async () => {
    const h = harness();
    expect(await h.run([photo(1)], "hey", "r1")).toEqual({ ok: true, error: null });
    expect(h.rpcs.map((r) => [r.p_kind, r.p_reply_to_id])).toEqual([["image", "r1"], ["text", undefined]]);
    const v = harness({ refuse: ["text"] });
    expect(await v.run([clip(1)], "hey")).toEqual({ ok: true, error: CAPTION_FAILED });
    expect(v.rpcs[0].p_kind).toBe("video");
    const no = harness({ refuse: ["image"] });
    expect(await no.run([photo(1)])).toEqual({ ok: false, error: SEND_FAILED });
  });
});

describe("choosing them", () => {
  it("adds to what is waiting, once each, ten at most", () => {
    const first = addPicks([photo(1)], [photo(1), photo(2)]);
    expect(first.picks).toHaveLength(2);
    expect(first.problem).toBeNull();
    const full = addPicks(first.picks, Array.from({ length: 12 }, (_, i) => photo(`n${i}`)));
    expect(full.picks).toHaveLength(10);
    expect(full.problem).toBe(TOO_MANY);
    expect(TOO_MANY).toBe("Up to 10 at a time.");
  });

  it("leaves out a clip the bucket would refuse, says why, and keeps the rest", () => {
    const got = addPicks([], [clip("big", 51 * 1024 * 1024), photo(1)]);
    expect(got.picks).toEqual([photo(1)]);
    expect(got.problem).toBe("Video is too large (max 50MB).");
  });
});
