import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { NAME_FONTS } from "@/lib/cosmetics";
import { buildFrameCatalog, type FrameRow } from "@hypefy/core/frames";
import { NAME_FACES, mixHex, nameStyleFor } from "../apps/mobile/src/cosmetics/name-style";
import { loadFrameCatalog, resetFrameCatalog } from "../apps/mobile/src/cosmetics/frame-catalog";
import { wearerOf, type ChatProfile } from "../apps/mobile/src/messages/load";

/**
 * The phone drew no cosmetics at all: no frames, no name faces, no glows,
 * although the profile is the product's hook. These hold the phone to the
 * web's catalogue and the web's wearing rule.
 */

const MOBILE = join(__dirname, "..", "apps", "mobile");

function code(rel: string): string {
  return readFileSync(join(MOBILE, rel), "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

/** x-height over units-per-em, read from the font file's own tables. */
function xHeightRatio(file: string): number {
  const buf = readFileSync(file);
  const tables = buf.readUInt16BE(4);
  const offsets: Record<string, number> = {};
  for (let i = 0; i < tables; i++) {
    const rec = 12 + i * 16;
    offsets[buf.toString("latin1", rec, rec + 4)] = buf.readUInt32BE(rec + 8);
  }
  const upm = buf.readUInt16BE(offsets["head"] + 18);
  const os2 = offsets["OS/2"];
  expect(buf.readUInt16BE(os2), `${file} has no sxHeight`).toBeGreaterThanOrEqual(2);
  return buf.readInt16BE(os2 + 86) / upm;
}

describe("name faces", () => {
  it("are the web's faces, by id", () => {
    expect(NAME_FACES.map((f) => f.id)).toEqual(NAME_FONTS.map((f) => f.id));
  });

  it("each is bundled, registered under its family, with its licence beside it", () => {
    const assets = code("src/cosmetics/name-font-assets.ts");
    for (const face of NAME_FACES) {
      const file = join(MOBILE, "assets/fonts/names", `${face.family}.ttf`);
      expect(existsSync(file), file).toBe(true);
      expect(assets).toMatch(new RegExp(`"${face.family}": \\w+,`));
      expect(assets).toMatch(new RegExp(`from "\\.\\./\\.\\./assets/fonts/names/${face.family}\\.ttf"`));
      const licence = face.family.split("-")[0];
      expect(existsSync(join(MOBILE, "assets/fonts/names", `${licence}.LICENSE.txt`)), licence).toBe(true);
    }
  });

  it("scale stands in for font-size-adjust: 0.52, measured from each file", () => {
    for (const face of NAME_FACES) {
      const want = 0.52 / xHeightRatio(join(MOBILE, "assets/fonts/names", `${face.family}.ttf`));
      expect(face.scale, face.id).toBeCloseTo(want, 2);
    }
  });
});

describe("nameStyleFor (the web's nameStyle rule)", () => {
  const premium = { name_font: "font-script", name_glow: "glow-lime", is_premium: true };

  it("draws the face, scaled, once the faces have loaded", () => {
    const s = nameStyleFor(premium, 20, true);
    expect(s?.fontFamily).toBe("Pacifico-Regular");
    expect(s?.fontSize).toBe(22.6);
  });

  it("leaves the face out until they have, but glows at once", () => {
    const s = nameStyleFor(premium, 20, false);
    expect(s?.fontFamily).toBeUndefined();
    expect(s?.color).toBe(mixHex("#a3e635", "#ffffff", 0.3));
    expect(s?.textShadowColor).toBe("#a3e635cc");
  });

  it("drops everything once Premium lapses", () => {
    expect(nameStyleFor({ ...premium, is_premium: false }, 20, true)).toBeNull();
  });

  it("is plain for nobody, for no items, and for ids it does not know", () => {
    expect(nameStyleFor(null, 20, true)).toBeNull();
    expect(nameStyleFor({ is_premium: true }, 20, true)).toBeNull();
    expect(nameStyleFor({ name_font: "font-gone", name_glow: "glow-gone", is_premium: true }, 20, true)).toBeNull();
  });
});

describe("mixHex (color-mix in srgb)", () => {
  it("mixes by share of the first colour", () => {
    expect(mixHex("#000000", "#ffffff", 0.3)).toBe("#b3b3b3");
    expect(mixHex("#ff0000", "#0000ff", 1)).toBe("#ff0000");
    expect(mixHex("#ff0000", "#0000ff", 0)).toBe("#0000ff");
  });
});

describe("buildFrameCatalog", () => {
  const row = (over: Partial<FrameRow>): FrameRow => ({
    id: "f1", name: "One", tier: "shop", asset_path: "frames/one.svg",
    scale: "1.2", offset_x: "0.1", offset_y: null, rotation: "15", ...over,
  });

  it("builds uploaded frames with their public url and numbers from strings", () => {
    const c = buildFrameCatalog([row({})], "https://x.supabase.co/");
    expect(c.f1).toEqual({
      id: "f1", label: "One", tier: "shop",
      url: "https://x.supabase.co/storage/v1/object/public/cosmetics/frames/one.svg",
      scale: 1.2, offsetX: 0.1, offsetY: 0, rotation: 15,
    });
  });

  it("keeps the code-drawn frame without a file, and drops any other row without one", () => {
    const c = buildFrameCatalog([row({ id: "deco-bolt", asset_path: null, tier: null, name: null }), row({ id: "nofile", asset_path: null })], "https://x");
    expect(c["deco-bolt"]).toMatchObject({ url: null, tier: "premium", label: "Bolt" });
    expect(c.nofile).toBeUndefined();
  });
});

describe("loadFrameCatalog", () => {
  beforeEach(() => resetFrameCatalog());

  function fake(results: { data: unknown; error: { message: string } | null }[]) {
    const calls: string[] = [];
    const client = {
      from(table: "products") {
        calls.push(`from ${table}`);
        return {
          select(cols: string) {
            calls.push(`select ${cols}`);
            return {
              eq(a: string, av: unknown) {
                calls.push(`eq ${a}=${String(av)}`);
                return {
                  eq(b: string, bv: unknown) {
                    calls.push(`eq ${b}=${String(bv)}`);
                    return {
                      order(c: string, o: { ascending: boolean }) {
                        calls.push(`order ${c} ${o.ascending}`);
                        return Promise.resolve(results.shift()!);
                      },
                    };
                  },
                };
              },
            };
          },
        };
      },
    };
    return { client, calls };
  }

  it("reads the active avatar decorations in order, once per session", async () => {
    const { client, calls } = fake([{ data: [{ id: "f1", name: "One", tier: "shop", asset_path: "a.svg", scale: 1, offset_x: 0, offset_y: 0, rotation: 0 }], error: null }]);
    const a = await loadFrameCatalog(client, "https://x");
    const b = await loadFrameCatalog(client, "https://x");
    expect(Object.keys(a)).toEqual(["f1"]);
    expect(b).toBe(a);
    expect(calls).toEqual([
      "from products",
      "select id, name, tier, asset_path, scale, offset_x, offset_y, rotation",
      "eq kind=avatar_decoration",
      "eq active=true",
      "order sort true",
    ]);
  });

  it("a failed read draws nothing and is tried again next time", async () => {
    const { client, calls } = fake([
      { data: null, error: { message: "offline" } },
      { data: [{ id: "f1", name: null, tier: "shop", asset_path: "a.svg", scale: 1, offset_x: 0, offset_y: 0, rotation: 0 }], error: null },
    ]);
    expect(await loadFrameCatalog(client, "https://x")).toEqual({});
    expect(Object.keys(await loadFrameCatalog(client, "https://x"))).toEqual(["f1"]);
    expect(calls.filter((c) => c.startsWith("from")).length).toBe(2);
  });
});

describe("who a conversation row wears", () => {
  const other = { id: "u" } as ChatProfile;
  it("the other person in a one-to-one, nobody in a group", () => {
    expect(wearerOf("direct", other)).toBe(other);
    expect(wearerOf(null, other)).toBe(other);
    expect(wearerOf("group", other)).toBeNull();
  });
});

describe("drawn where the web draws them", () => {
  const FRAMED: [string, RegExp][] = [
    ["app/u/[username].tsx", /<AvatarFrame wearer=\{p\} size=\{AVATAR\}>/],
    ["src/feed/FeedCard.tsx", /<AvatarFrame wearer=\{profile\} size=\{AVATAR\}>\s*<Avatar /],
    // 38 since 14 Dec 2026, the web ReelCard's Avatar size (it was 34).
    ["app/(tabs)/shots.tsx", /<AvatarFrame wearer=\{profile\} size=\{38\}>\s*<Avatar /],
    // 15 Dec: the row's size is the web's `compact ? 28 : 34`.
    ["src/comments/CommentsView.tsx", /<AvatarFrame wearer=\{profile\} size=\{size\}>\s*<Avatar /],
    // 52 since 14 Dec 2026, the web inbox's size (it was 48).
    ["app/(tabs)/messages.tsx", /<AvatarFrame wearer=\{wearer\} size=\{52\}>\s*<Avatar /],
    // size 36 since 15 Dec 2026: the web's chat header (was 30).
    ["app/messages/[id].tsx", /<AvatarFrame wearer=\{header\.wearer\} size=\{36\}>\s*<Avatar /],
  ];
  it.each(FRAMED)("%s frames its avatar", (rel, shape) => {
    expect(code(rel)).toMatch(shape);
  });

  const NAMED: [string, RegExp][] = [
    // text-base since 14 Dec 2026, the web's ProfileHeader size (was 19).
    ["app/u/[username].tsx", /<DisplayName name=\{name\} profile=\{p\} size=\{type\.base\}/],
    ["app/(tabs)/messages.tsx", /<DisplayName name=\{title\} profile=\{wearer\}/],
    ["app/messages/[id].tsx", /<DisplayName name=\{header\.title\} profile=\{header\.wearer\}/],
  ];
  it.each(NAMED)("%s styles the name", (rel, shape) => {
    expect(code(rel)).toMatch(shape);
  });

  it("the feed card's name stays plain, as the web's does", () => {
    expect(code("src/feed/FeedCard.tsx")).not.toMatch(/<DisplayName/);
  });

  it("the list row's wearer is wearerOf, not the raw member", () => {
    expect(code("app/(tabs)/messages.tsx")).toMatch(/const wearer = wearerOf\(row\.type, other\);/);
  });

  it("the header's wearer is wearerOf, not the raw member", () => {
    // The header returns more since 15 Dec 2026 (members, readers, muted);
    // the wearer is still wearerOf.
    expect(code("src/messages/load.ts")).toMatch(/return \{\s*title,\s*other,\s*wearer: wearerOf\(conv\?\.type, other\),/);
  });
});
