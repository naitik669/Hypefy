// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { blurhashPixels, clipHeight, NO_TONE, shotTone, soundTurn, type Pixels } from "@hypefy/core/shot-look";
import { readFollow } from "@hypefy/core/follow";
import { ShotLine } from "@/components/shots/ShotLine";

/** Look B for Shots, picked 31 Dec 2026: what can be run is run here. */

/** 9 by 16, painted by a function of the pixel. */
const paint = (at: (x: number, y: number) => [number, number, number]): Pixels => {
  const data: number[] = [];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 9; x++) data.push(...at(x, y), 255);
  return { width: 9, height: 16, data };
};
const luma = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
};

describe("the clip's box", () => {
  it("is 9:16 of the width, and never taller than the page", () => {
    expect(clipHeight(412, 820)).toBe(732);
    expect(clipHeight(360, 488)).toBe(488);
  });
});

describe("the tone a clip fades into", () => {
  it("is dark enough for white words however bright the clip's foot is, and keeps its colour", () => {
    const sand = shotTone(paint(() => [250, 220, 180]));
    expect(luma(sand.dark)).toBeLessThanOrEqual(35);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(sand.dark.slice(i, i + 2), 16));
    expect(r! > g! && g! > b!).toBe(true);
  });
  it("is the foot's, not the sky's, and a foot already dark is left alone", () => {
    expect(shotTone(paint((_, y) => (y < 8 ? [255, 255, 255] : [10, 12, 14]))).dark).toBe("#0a0c0e");
  });
});

describe("whether the buttons need a case", () => {
  it("yes when any stretch behind them is bright, no for brightness anywhere else", () => {
    expect(shotTone(paint(() => [250, 250, 250])).bright).toBe(true);
    // Bare sky behind the star only, dark grass below.
    expect(shotTone(paint((_, y) => (y < 10 ? [245, 245, 245] : [30, 40, 30]))).bright).toBe(true);
    expect(shotTone(paint((x) => (x < 7 ? [250, 250, 250] : [60, 60, 60]))).bright).toBe(false);
    expect(shotTone(paint((_, y) => (y < 6 ? [250, 250, 250] : [60, 60, 60]))).bright).toBe(false);
  });
  it("nothing to read is black, with no case", () => {
    expect(shotTone({ width: 0, height: 0, data: [] })).toEqual(NO_TONE);
  });
});

describe("a blurhash read back into a picture", () => {
  const B83 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~";
  const b83 = (n: number, digits: number) => Array.from({ length: digits }, (_, i) => B83[Math.floor(n / 83 ** (digits - 1 - i)) % 83]).join("");
  const px = (p: Pixels, x: number, y: number) => Array.from({ length: 3 }, (_, i) => p.data[(y * p.width + x) * 4 + i]!);

  it("one colour comes back as that colour", () => {
    // Size flag 0 (1x1), no AC, then #ff8000 as four base-83 digits.
    const dc = b83(0xff8000, 4);
    const p = blurhashPixels(`00${dc}`, 4, 4)!;
    expect(px(p, 0, 0)).toEqual([255, 128, 0]);
    expect(px(p, 3, 3)).toEqual([255, 128, 0]);
  });
  it("the format's own example: light at the top, sand at the foot", () => {
    // blurha.sh's first picture, a beach under a pale sky.
    const p = blurhashPixels("LEHV6nWB2yk8pyo0adR*.7kCMdnj", 9, 16)!;
    expect(p.data).toHaveLength(9 * 16 * 4);
    for (const v of Array.from(p.data)) expect(v >= 0 && v <= 255).toBe(true);
    const [r, , b] = px(p, 4, 14);
    expect(r!).toBeGreaterThan(b!);
    const [r2, , b2] = px(p, 4, 1);
    expect(r! - b!).toBeGreaterThan(r2! - b2!);
  });
  it("each colour's wave goes to that colour, the right way up", () => {
    // 1x2 on mid grey: one wave down the picture, full on in one colour (18) and flat (9) in the others.
    for (const c of [0, 1, 2]) {
      const q = [9, 9, 9];
      q[c] = 18;
      const p = blurhashPixels(`${b83(9, 1)}${b83(82, 1)}${b83(0x808080, 4)}${b83(q[0]! * 361 + q[1]! * 19 + q[2]!, 2)}`, 1, 16)!;
      const [top, foot] = [px(p, 0, 0), px(p, 0, 15)];
      for (const i of [0, 1, 2]) {
        if (i === c) expect(top[i]! - foot[i]!, `colour ${i}`).toBeGreaterThan(100);
        else expect([top[i], foot[i]], `colour ${i}`).toEqual([128, 128]);
      }
    }
  });
  it("is null for anything else, never a wrong picture", () => {
    for (const bad of ["", "LEHV6", "LEHV6nWB2yk8pyo0adR*.7kCMdn", 'LEHV6nWB2yk8pyo0adR*.7kCMdn"']) expect(blurhashPixels(bad), bad).toBeNull();
  });
});

describe("where you stand with a Shot's author", () => {
  type Answer = { data: unknown; error: unknown };
  const db = (answers: Record<string, Answer | "throw">) => {
    const asked: string[] = [];
    const from = (table: string) => {
      const q = {
        select: () => q,
        eq: (col: string, v: string) => (asked.push(`${table}.${col}=${v}`), q),
        maybeSingle: async () => {
          const a = answers[table]!;
          if (a === "throw") throw new Error("offline");
          return a;
        },
      };
      return q;
    };
    return { client: { from } as never, asked };
  };
  const no = { data: null, error: null };
  const yes = { data: { id: "1" }, error: null };

  it("following, asked, or neither, the right way round", async () => {
    const one = db({ follows: yes, follow_requests: no });
    expect(await readFollow(one.client, "me", "them")).toBe("following");
    expect(one.asked).toEqual(expect.arrayContaining(["follows.follower_id=me", "follows.following_id=them", "follow_requests.requester_id=me", "follow_requests.target_id=them"]));
    expect(await readFollow(db({ follows: no, follow_requests: yes }).client, "me", "them")).toBe("requested");
    expect(await readFollow(db({ follows: no, follow_requests: no }).client, "me", "them")).toBe("none");
  });
  it("not known when either read fails: a wrong Follow would unfollow them", async () => {
    const err = { data: null, error: { message: "no" } };
    expect(await readFollow(db({ follows: err, follow_requests: no }).client, "me", "them")).toBeNull();
    expect(await readFollow(db({ follows: no, follow_requests: err }).client, "me", "them")).toBeNull();
    expect(await readFollow(db({ follows: "throw", follow_requests: no }).client, "me", "them")).toBeNull();
  });
});

describe("the line under the name", () => {
  const track = { id: "7", title: "Night bus", artist: "Kabir" } as never;
  let host: HTMLDivElement;
  let root: Root;
  const draw = (props: { caption: string | null; active?: boolean; open?: boolean; onOpen?: (o: boolean) => void }) =>
    act(() => root.render(createElement(ShotLine, { track, active: true, open: false, onOpen: () => {}, ...props })));
  const later = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
  const hidden = (sel: string) => host.querySelector(sel)!.className.includes("opacity-0");

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.useFakeTimers();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    // jsdom lays nothing out: say the line is cut short.
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(500);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("caption, then the sound for 2.8s, then the caption for good", () => {
    draw({ caption: "hello" });
    expect([hidden("[data-shot-caption]"), hidden("[data-shot-sound-line]")]).toEqual([false, true]);
    later(449);
    expect(hidden("[data-shot-sound-line]")).toBe(true);
    later(1);
    expect([hidden("[data-shot-caption]"), hidden("[data-shot-sound-line]")]).toEqual([true, false]);
    later(2799);
    expect(hidden("[data-shot-sound-line]")).toBe(false);
    later(1);
    expect(hidden("[data-shot-sound-line]")).toBe(true);
    later(20_000);
    expect(hidden("[data-shot-caption]")).toBe(false);
  });
  it("waits while the Shot is not on screen, and a swipe away stops it", () => {
    draw({ caption: "hello", active: false });
    later(1000);
    expect(hidden("[data-shot-sound-line]")).toBe(true);
    draw({ caption: "hello", active: true });
    later(500);
    draw({ caption: "hello", active: false });
    expect(hidden("[data-shot-sound-line]")).toBe(true);
    const seen: boolean[] = [];
    soundTurn((on) => seen.push(on))();
    later(9000);
    expect(seen).toEqual([]);
  });
  it("with no caption the sound keeps the line", () => {
    draw({ caption: null });
    later(9000);
    expect(hidden("[data-shot-sound-line]")).toBe(false);
  });
  it("only what is showing can be pressed", () => {
    draw({ caption: "hello" });
    const more = () => host.querySelector("[data-shot-caption] button")!.className;
    const sound = () => host.querySelector("[data-shot-sound-line]")!.className;
    expect(more()).toContain("pointer-events-auto");
    expect(sound()).not.toContain("pointer-events-auto");
    later(450);
    expect(more()).not.toContain("pointer-events-auto");
    expect(sound()).toContain("pointer-events-auto");
  });
  it("more opens the caption, and an open caption is not taken by the sound", () => {
    const onOpen = vi.fn();
    draw({ caption: "hello", onOpen });
    act(() => host.querySelector<HTMLButtonElement>("[data-shot-caption] button")!.click());
    expect(onOpen).toHaveBeenCalledWith(true);
    draw({ caption: "hello", open: true });
    later(500);
    expect(hidden("[data-shot-caption]")).toBe(false);
    expect(host.querySelector("[data-shot-caption] button")!.textContent).toBe("less");
  });
});
