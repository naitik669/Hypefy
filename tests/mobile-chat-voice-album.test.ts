import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import {
  albumMedia,
  albumOf,
  folderDeck,
  forgetVoiceSpeed,
  litBars,
  setVoiceSpeed,
  voiceOf,
  voiceShape,
  voiceSpeed,
  voiceTime,
} from "../apps/mobile/src/messages/bubbles";
import { barCount, resamplePeaks, STATIC_BARS, voiceWidth } from "@hypefy/core/voice-peaks";
import { encodeAlbum, type Album } from "@hypefy/core/chat-album";
import { DECK } from "@hypefy/core/media-folder";
import { installKv, memoryKv, resetKv } from "@hypefy/core/kv";

/**
 * Voice notes and albums in a phone thread: the web's VoiceMessage and
 * MediaFolder. Before this the phone wrote "Sent a voice — open it on the
 * web" (11 voice notes and 7 albums on live, 21 Dec). Rules are driven;
 * drawing and wiring are read.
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

afterEach(() => {
  forgetVoiceSpeed();
  resetKv();
});

describe("a voice note's body", () => {
  it("reads url, duration and peaks from the JSON", () => {
    expect(voiceOf(JSON.stringify({ url: "u/a.m4a", duration: 7.5, peaks: [10, 50, 90] }))).toEqual({
      url: "u/a.m4a",
      duration: 7.5,
      peaks: [10, 50, 90],
    });
  });

  it("takes an old note's bare URL as the URL", () => {
    expect(voiceOf("https://x/v.m4a")).toEqual({ url: "https://x/v.m4a", duration: undefined, peaks: undefined });
  });

  it("drops peaks unless every one is a number, and a duration that is not one", () => {
    const v = voiceOf(JSON.stringify({ url: "u", duration: "7", peaks: [1, "2", 3] }));
    expect(v?.peaks).toBeUndefined();
    expect(v?.duration).toBeUndefined();
  });

  it("falls back to the body when the JSON names no URL, and is nothing with no body", () => {
    const body = JSON.stringify({ duration: 3 });
    expect(voiceOf(body)?.url).toBe(body);
    expect(voiceOf(null)).toBeNull();
    expect(voiceOf("")).toBeNull();
  });
});

describe("the voice bubble's shape", () => {
  it("is as wide as the note, with as many bars as fit, drawn from its own peaks", () => {
    const peaks = Array.from({ length: 50 }, (_, i) => i * 2);
    const s = voiceShape(12, peaks);
    expect(s.width).toBe(voiceWidth(12));
    expect(s.bars).toEqual(resamplePeaks(peaks, barCount(voiceWidth(12))));
  });

  it("uses the gentle fallback shape on a note with no peaks", () => {
    expect(voiceShape(4, undefined).bars).toEqual(resamplePeaks(STATIC_BARS, barCount(voiceWidth(4))));
    expect(voiceShape(4, []).bars).toEqual(resamplePeaks(STATIC_BARS, barCount(voiceWidth(4))));
  });

  it("lights bars by how much is played, and shows the length until it plays", () => {
    expect(litBars(0.5, 20)).toBe(10);
    expect(litBars(0.26, 10)).toBe(3);
    expect(voiceTime(false, 0, 0, 9)).toBe(9);
    expect(voiceTime(true, 0, 0.2, 9)).toBe(0.2);
    expect(voiceTime(false, 0.4, 3.6, 9)).toBe(3.6);
  });
});

describe("the playback speed", () => {
  it("starts at the stored speed, else 1x", () => {
    expect(voiceSpeed()).toBe(1);
    const store = memoryKv();
    store.set("hypefy_voice_speed", "2");
    installKv(store);
    expect(voiceSpeed()).toBe(2);
  });

  it("is kept for the next note once picked, even with no store", () => {
    setVoiceSpeed(1.5);
    expect(voiceSpeed()).toBe(1.5);
  });
});

describe("the album folder", () => {
  const item = (n: number) => ({ url: `u/${n}.jpg`, type: "image" as const });
  const album = (n: number): Album => ({ caption: "trip", items: Array.from({ length: n }, (_, i) => item(i)) });

  it("reads an album body and nothing else", () => {
    expect(albumOf(encodeAlbum(album(2)))?.items).toHaveLength(2);
    expect(albumOf("hello")).toBeNull();
  });

  it("stands up to three photos, the first in front, in the web's slots", () => {
    const three = folderDeck(album(3));
    expect(three.cards.map((c) => c.item.url)).toEqual(["u/2.jpg", "u/1.jpg", "u/0.jpg"]);
    expect(three.cards.map((c) => c.left)).toEqual(DECK.map((d) => d.left));
    expect(three.cards.map((c) => c.front)).toEqual([false, false, true]);
    expect(three.hidden).toBe(0);
  });

  it("two photos take the front two slots", () => {
    const two = folderDeck(album(2));
    expect(two.cards.map((c) => c.rotate)).toEqual([DECK[1].rotate, DECK[2].rotate]);
    expect(two.cards[1].front).toBe(true);
  });

  it("counts the rest for the front photo's +n", () => {
    expect(folderDeck(album(7)).hidden).toBe(4);
  });

  it("hands the viewer every item, a video as a video", () => {
    const a: Album = { caption: "", items: [item(0), { url: "u/v.mp4", type: "video" }] };
    expect(albumMedia("m1", "s1", "2026-12-21T00:00:00Z", a)).toEqual([
      { id: "m1-0", messageId: "m1", senderId: "s1", at: "2026-12-21T00:00:00Z", kind: "image", url: "u/0.jpg" },
      { id: "m1-1", messageId: "m1", senderId: "s1", at: "2026-12-21T00:00:00Z", kind: "video", url: "u/v.mp4" },
    ]);
  });
});

describe("the web draws from the same numbers", () => {
  it("the web's voice bubble uses core's fallback bars and clock, with no copy of its own", () => {
    const web = readFileSync("src/components/messages/VoiceMessage.tsx", "utf8");
    expect(web).toMatch(/import \{[^}]*STATIC_BARS[^}]*voiceClock as fmt[^}]*\} from "@\/lib\/voice-peaks"/);
    expect(code("src/components/messages/VoiceMessage.tsx")).not.toMatch(/function staticBar|const BARS =/);
  });

  it("the web's folder uses core's geometry", () => {
    const web = code("src/components/messages/MediaFolder.tsx");
    expect(web).not.toMatch(/const (W|H|GLASS_H|CARD_W|CARD_H|DECK) =/);
    expect(readFileSync("src/components/messages/MediaFolder.tsx", "utf8")).toMatch(/from "@hypefy\/core\/media-folder"/);
  });
});

describe("the thread draws them", () => {
  const thread = code("apps/mobile/app/messages/[id].tsx");
  const bubble = thread.slice(thread.indexOf("function Bubble("));
  const voice = code("apps/mobile/src/messages/VoiceBubble.tsx");
  const folder = code("apps/mobile/src/messages/AlbumFolder.tsx");

  it("returns a voice bubble or a folder before it would write the web fallback", () => {
    const fallback = bubble.indexOf("open it on the web");
    expect(bubble).toMatch(/const voice = !gone && message\.kind === "voice" \? voiceOf\(message\.body\) : null;\s*if \(voice\) return <VoiceBubble voice=\{voice\} mine=\{mine\} onHold=\{onHold\} \/>;/);
    expect(bubble).toMatch(/const album = !gone && message\.kind === "album" \? albumOf\(message\.body\) : null;\s*if \(album\) \{\s*return \(\s*<AlbumFolder/);
    expect(bubble.indexOf("<VoiceBubble")).toBeLessThan(fallback);
    expect(bubble.indexOf("<AlbumFolder")).toBeLessThan(fallback);
  });

  it("names you as the sender of your own album", () => {
    expect(thread).toMatch(/albumSender=\{\s*mine\s*\?\s*\{ name: "You"/);
    expect(bubble).toMatch(/sender=\{albumSender\}/);
  });

  it("the voice bubble plays at the chosen speed, remembers a change, and seeks where tapped", () => {
    expect(voice).toMatch(/player\.setPlaybackRate\(speed\)/);
    expect(voice).toMatch(/const next = nextSpeed\(speed\);\s*setSpeed\(next\);\s*setVoiceSpeed\(next\);/);
    expect(voice).toMatch(/e\.nativeEvent\.locationX \/ barsW/);
    expect(voice).toMatch(/player\.seekTo\(r \* status\.duration\)/);
  });

  it("the folder opens the album in the viewer", () => {
    expect(folder).toMatch(/onPress=\{\(\) => setOpen\(true\)\}/);
    expect(folder).toMatch(/<SharedViewer\s+items=\{albumMedia\(messageId, senderId, at, album\)\}/);
    expect(folder).toMatch(/onLongPress=\{onHold\}/);
  });
});
