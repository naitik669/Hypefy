import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NAME_FONTS } from "@/lib/cosmetics";
import { NAMEPLATES } from "../packages/core/src/nameplates";
import { NAME_FACES } from "../apps/mobile/src/cosmetics/name-style";
import {
  FACE_LABELS,
  FACE_TIER,
  STYLE_COLUMNS,
  changedFields,
  loadStyle,
  patchFor,
  saveLabel,
  saveLook,
  wardrobe,
  type Look,
  type StyleClient,
} from "../apps/mobile/src/style/look";

/**
 * Your style on the phone (18 Dec 2026): the web's /settings/style
 * StyleEditor. The loader and Save take their client, so they are driven
 * with a recording fake; the wardrobe is core's `unlocked`, the rule
 * owns_product enforces.
 */

type Op = [string, ...unknown[]];
type Call = { table: string; ops: Op[] };
function fake(answer: (c: Call) => { data: unknown; error: unknown }) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "update"]) {
        b[m] = (...args: unknown[]) => {
          call.ops.push([m, ...args]);
          return b;
        };
      }
      b.maybeSingle = () => Promise.resolve(answer(call));
      b.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(answer(call)).then(ok, bad);
      return b;
    },
  } as unknown as StyleClient;
  return { client, calls };
}

const PLAIN: Look = { name_font: null, name_glow: null, avatar_decoration: null, bubble_style: null, nameplate: null };

describe("loading and saving", () => {
  it("reads your profile's look and what you bought", async () => {
    const w = fake((c) => (c.table === "profiles" ? { data: { id: "me", is_premium: false }, error: null } : { data: [{ product_id: "plate-ember" }], error: null }));
    const got = await loadStyle(w.client, "me");
    expect(got!.owned).toEqual(["plate-ember"]);
    expect(w.calls[0].ops).toContainEqual(["select", STYLE_COLUMNS]);
    expect(w.calls[0].ops).toContainEqual(["eq", "id", "me"]);
    expect(w.calls[1].ops).toContainEqual(["eq", "user_id", "me"]);
    for (const col of ["name_font", "name_glow", "avatar_decoration", "bubble_style", "nameplate", "is_premium", "banner_url"]) {
      expect(STYLE_COLUMNS.split(", ")).toContain(col);
    }
  });

  it("a refused purchases read fails loudly (it would hide everything you own)", async () => {
    const w = fake((c) => (c.table === "profiles" ? { data: { id: "me" }, error: null } : { data: null, error: { message: "denied" } }));
    await expect(loadStyle(w.client, "me")).rejects.toThrow(/denied/);
  });

  it("only what changed is sent, to your own row", async () => {
    const draft = { ...PLAIN, nameplate: "plate-lime", name_glow: "glow-lime" };
    expect(changedFields(draft, PLAIN).sort()).toEqual(["name_glow", "nameplate"]);
    expect(patchFor(draft, PLAIN)).toEqual({ nameplate: "plate-lime", name_glow: "glow-lime" });
    const back = { ...PLAIN, nameplate: "plate-lime" };
    // Taking something off is a change too, sent as null.
    expect(patchFor(PLAIN, back)).toEqual({ nameplate: null });
    const w = fake(() => ({ data: null, error: null }));
    expect(await saveLook(w.client, "me", { nameplate: "plate-lime" })).toBeNull();
    expect(w.calls[0].ops).toEqual([["update", { nameplate: "plate-lime" }], ["eq", "id", "me"]]);
  });

  it("a refusal says the web's words: not yours yet, or try again", async () => {
    expect(await saveLook(fake(() => ({ data: null, error: { message: "Not unlocked: plate-ember" } })).client, "me", {})).toBe("One of these isn't yours yet");
    expect(await saveLook(fake(() => ({ data: null, error: { message: "timeout" } })).client, "me", {})).toBe("Couldn't save. Try again.");
    // Only the trigger's own words mean "not yours": any other mention of unlocking is a plain failure.
    expect(await saveLook(fake(() => ({ data: null, error: { message: "could not unlock row" } })).client, "me", {})).toBe("Couldn't save. Try again.");
  });

  it("the Save label counts the changes", () => {
    expect(saveLabel(1)).toBe("Save change");
    expect(saveLabel(3)).toBe("Save 3 changes");
    expect(saveLabel(0)).toBe("Save 0 changes");
  });
});

describe("the wardrobe holds only what you own", () => {
  const catalog = {
    "frame-up": { id: "frame-up", label: "Up", tier: "shop" as const, url: "https://x/f.png", scale: 1, offsetX: 0, offsetY: 0, rotation: 0 },
    "deco-bolt": { id: "deco-bolt", label: "Bolt", tier: "premium" as const, url: null, scale: 1, offsetX: 0, offsetY: 0, rotation: 0 },
  };

  it("without Premium: free things, and Shop things you bought", () => {
    const w = wardrobe(["plate-ember", "frame-up"], false, catalog);
    expect(w.plates.map((p) => p.id)).toEqual(["plate-ember"]);
    expect(w.frames.map((f) => f.id)).toEqual(["frame-up"]);
    expect(w.faces).toEqual([]);
  });

  it("with Premium: every Premium and Shop thing, Bolt once, code frames first", () => {
    const w = wardrobe([], true, catalog);
    expect(w.plates).toHaveLength(NAMEPLATES.length);
    expect(w.frames.map((f) => f.id)).toEqual(["deco-bolt", "frame-up"]);
    expect(w.faces.map((f) => f.id)).toEqual(Object.keys(FACE_LABELS));
  });

  it("a frame with no artwork from the catalogue is not offered twice or at all", () => {
    const w = wardrobe([], true, { ghost: { ...catalog["frame-up"], id: "ghost", url: null } });
    expect(w.frames.map((f) => f.id)).toEqual(["deco-bolt"]);
  });

  it("the name faces' labels and tier are the web's NAME_FONTS, and the phone draws every one", () => {
    expect(Object.entries(FACE_LABELS)).toEqual(NAME_FONTS.map((f) => [f.id, f.label]));
    expect(NAME_FONTS.every((f) => f.tier === FACE_TIER)).toBe(true);
    expect(NAME_FACES.map((f) => f.id).sort()).toEqual(Object.keys(FACE_LABELS).sort());
  });
});

function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
}
const read = (f: string) => code(readFileSync(join(__dirname, "../apps/mobile", f), "utf8"));

describe("the screen (JSX, read as source)", () => {
  it("the card previews the DRAFT, and nothing is stored until Save", () => {
    const src = read("app/settings/style.tsx");
    expect(src).toMatch(/const view = \{ \.\.\.draft, is_premium: premium \};/);
    expect(src).toMatch(/<AvatarFrame wearer=\{view\} size=\{76\}>/);
    expect(src).toMatch(/<DisplayName name=\{name\} profile=\{view\} size=\{18\}/);
    expect(src).toMatch(/saveLook\(supabase as never, me\.id, patchFor\(draft, saved\)\)/);
    expect(src).toMatch(/onPress=\{\(\) => setDraft\(saved\)\}/);
  });

  it("Settings lists Your style where the web does", () => {
    const rows = readFileSync(join(__dirname, "../apps/mobile/src/settings/rows.ts"), "utf8");
    expect(rows).toMatch(/\{ path: "\/settings\/profile"[^\n]*\n\s*\{ path: "\/settings\/style", label: "Your style"/);
  });
});
