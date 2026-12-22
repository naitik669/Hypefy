import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { chatMediaUrl, drawnAs, forgetSignedLinks, mediaBox, SIGNED_TTL_SECONDS } from "../apps/mobile/src/messages/media";
import { MEDIA_W } from "@hypefy/core/chat-media";
import { STROKE_FILTER } from "@/components/stickers/StickerImage";

/**
 * A chat on the phone draws what the web draws for the kinds people
 * actually send besides text (30 days to 14 Dec on live: 34 stickers,
 * 11 GIFs, 35 texts): stickers, GIPHY stickers, GIFs and photos.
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

const A = "0b5a6a3e-1f2c-4d5e-8f90-123456789abc";
const B = "1c6b7b4f-2a3d-4e6f-9a01-23456789abcd";
const stickerMeta = { sticker_id: B, path: `${A}/${B}.webp`, edge: "stroke", w: 400, h: 300 };
const GIPHY = "https://media2.giphy.com/media/abc123/giphy.webp";

describe("what a message draws", () => {
  it("a sticker is the sticker it carries", () => {
    const d = drawnAs({ id: "m", kind: "sticker", body: null, is_unsent: false, metadata: stickerMeta });
    expect(d).toEqual({ as: "sticker", sticker: { id: B, path: `${A}/${B}.webp`, edge: "stroke", width: 400, height: 300 } });
  });

  it("an unsent sticker or photo draws nothing", () => {
    expect(drawnAs({ id: "m", kind: "sticker", body: null, is_unsent: true, metadata: stickerMeta })).toBeNull();
    expect(drawnAs({ id: "m", kind: "image", body: "https://x/y.jpg", is_unsent: true, metadata: null })).toBeNull();
  });

  it("a GIF flagged as a GIPHY sticker is drawn as a sticker, only from GIPHY's hosts", () => {
    const meta = { giphy_sticker: true, w: 200, h: 100 };
    expect(drawnAs({ id: "m", kind: "gif", body: GIPHY, is_unsent: false, metadata: meta })).toEqual({
      as: "giphy-sticker",
      giphy: { url: GIPHY, w: 200, h: 100 },
    });
    const elsewhere = drawnAs({ id: "m", kind: "gif", body: "https://evil.example/x.gif", is_unsent: null, metadata: meta });
    expect(elsewhere).toMatchObject({ as: "media", kind: "gif" });
  });

  it("a GIF or photo is media at the size it carries", () => {
    expect(drawnAs({ id: "m", kind: "image", body: "https://x/y.jpg", is_unsent: false, metadata: { w: 1200, h: 900 } })).toEqual({
      as: "media",
      kind: "image",
      url: "https://x/y.jpg",
      size: { w: 1200, h: 900 },
    });
    expect(drawnAs({ id: "m", kind: "gif", body: GIPHY, is_unsent: false, metadata: null })).toMatchObject({ size: null });
  });

  it("text, and kinds not drawn yet, fall back to the bubble", () => {
    for (const kind of ["text", "voice", "post", "album", null]) {
      expect(drawnAs({ id: "m", kind, body: "hi", is_unsent: false, metadata: null })).toBeNull();
    }
    expect(drawnAs({ id: "m", kind: "image", body: null, is_unsent: false, metadata: null })).toBeNull();
  });
});

describe("the media box, by the web's rule", () => {
  it("a photo is MEDIA_W wide at its own shape", () => {
    expect(mediaBox("image", { w: 1000, h: 500 })).toEqual({ width: MEDIA_W, height: MEDIA_W / 2 });
    expect(mediaBox("image", { w: 100, h: 200 })).toEqual({ width: MEDIA_W, height: MEDIA_W * 2 });
  });

  it("a GIF keeps its own width up to MEDIA_W", () => {
    expect(mediaBox("gif", { w: 200, h: 100 })).toEqual({ width: 200, height: 100 });
    expect(mediaBox("gif", { w: 560, h: 280 })).toEqual({ width: MEDIA_W, height: MEDIA_W / 2 });
  });

  it("with no size yet, a square that the picture corrects on load", () => {
    expect(mediaBox("image", null)).toEqual({ width: MEDIA_W, height: MEDIA_W });
    expect(code("apps/mobile/src/messages/MessageMedia.tsx")).toMatch(/setMeasured\(\{ w: e\.source\.width, h: e\.source\.height \}\)/);
  });
});

describe("chat photos come through a signed link", () => {
  const PHOTO = "https://p.supabase.co/storage/v1/object/public/chat-media/u1/c1/a%20b.jpg";
  beforeEach(() => forgetSignedLinks());

  function signer(answer: { data: { signedUrl: string } | null; error: unknown }) {
    const sign = vi.fn(async () => answer);
    const from = vi.fn(() => ({ createSignedUrl: sign }));
    return { client: { storage: { from } }, sign, from };
  }

  it("a GIF is not ours and passes straight through", async () => {
    const s = signer({ data: { signedUrl: "never" }, error: null });
    expect(await chatMediaUrl(s.client, GIPHY)).toBe(GIPHY);
    expect(s.sign).not.toHaveBeenCalled();
  });

  it("a photo is signed for an hour, in its own bucket, at its decoded path", async () => {
    const s = signer({ data: { signedUrl: "https://signed/1" }, error: null });
    expect(await chatMediaUrl(s.client, PHOTO, 0)).toBe("https://signed/1");
    expect(s.from).toHaveBeenCalledWith("chat-media");
    expect(s.sign).toHaveBeenCalledWith("u1/c1/a b.jpg", 3600);
    expect(SIGNED_TTL_SECONDS).toBe(3600);
  });

  it("reused until five minutes before it dies, then signed again", async () => {
    const s = signer({ data: { signedUrl: "https://signed/1" }, error: null });
    await chatMediaUrl(s.client, PHOTO, 0);
    await chatMediaUrl(s.client, PHOTO, 54 * 60_000);
    expect(s.sign).toHaveBeenCalledTimes(1);
    await chatMediaUrl(s.client, PHOTO, 56 * 60_000);
    expect(s.sign).toHaveBeenCalledTimes(2);
  });

  it("a refused signing is null, and not remembered", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const s = signer({ data: null, error: { message: "not a member" } });
    expect(await chatMediaUrl(s.client, PHOTO, 0)).toBeNull();
    await chatMediaUrl(s.client, PHOTO, 1);
    expect(s.sign).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

describe("the bubbles", () => {
  const MEDIA = code("apps/mobile/src/messages/MessageMedia.tsx");
  const THREAD = code("apps/mobile/app/messages/[id].tsx");

  it("the stroke is the web's: white, the same offset, only for a stroke sticker", () => {
    const web = [...STROKE_FILTER.matchAll(/drop-shadow\((-?\d+)(?:px)? (-?\d+)(?:px)? 0 #fff\)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(web).toHaveLength(4);
    const px = Math.max(...web.flat().map(Math.abs));
    expect(MEDIA).toMatch(new RegExp(`const STROKE = ${px};`));
    expect(MEDIA).toMatch(/sticker\.edge === "stroke" &&\s*OFFSETS\.map/);
    expect(MEDIA).toMatch(/tintColor="#fff"/);
  });

  it("stickers tilt by core's stickerTilt and fit core's box", () => {
    expect(MEDIA).toMatch(/box = STICKER_BOX,/);
    expect(MEDIA).toMatch(/fitInBox\(sticker, box\)/);
    expect(MEDIA).toMatch(/const tilt = messageId \? stickerTilt\(messageId\) : 0;/);
    expect(MEDIA).toMatch(/rotate: `\$\{stickerTilt\(messageId\)\}deg`/);
    expect(code("apps/mobile/app/messages/[id].tsx")).toMatch(/<StickerPicture sticker=\{drawn\.sticker\} messageId=\{message\.id\} \/>/);
  });

  it("a photo loads through chatMediaUrl and opens full screen; a GIF is badged", () => {
    expect(MEDIA).toMatch(/chatMediaUrl\(supabase as unknown as Signer, url\)/);
    expect(MEDIA).toMatch(/onPress=\{kind === "image" \? \(\) => setOpen\(true\) : undefined\}/);
    expect(MEDIA).toMatch(/kind === "gif" && \(\s*<View style=\{styles\.badge\}>/);
  });

  it("the thread asks for metadata and draws through drawnAs, never for a removed message", () => {
    // metadata is still asked for; the select goes on past it since 15 Dec
    // 2026 (reply_to_id, pinned_at, edited_at for the web's quote, label, "edited"),
    // and since 22 Dec on to post_id, shot_id and their cards' joins
    // (tests/mobile-chat-cards.test.ts holds those).
    expect(readFileSync("apps/mobile/src/messages/load.ts", "utf8")).toMatch(/removed_at, metadata, reply_to_id, pinned_at, edited_at, post_id, shot_id, /);
    expect(THREAD).toMatch(/const drawn = gone \? null : drawnAs\(message\);/);
    expect(THREAD).toMatch(/!gone && !drawn && message\.kind && message\.kind !== "text"/);
  });

  it("a drawn message can still be held, which is where Report is", () => {
    // 15 Dec 2026: the long press opens the web's hold menu (onHold), whose
    // last row is Report on someone else's message; it used to go straight
    // to the report sheet. tests/mobile-safety.test.ts follows it on.
    expect(THREAD).toMatch(/<MediaPicture[^>]*onLongPress=\{onHold\}/);
    const sticker = THREAD.slice(THREAD.indexOf("if (drawn) {"));
    expect(sticker.slice(0, sticker.indexOf("</Pressable>"))).toMatch(/onLongPress=\{onHold\}/);
  });
});
