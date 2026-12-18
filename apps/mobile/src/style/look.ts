import { DECORATIONS, NAME_GLOWS, unlocked, type Tier } from "@hypefy/core/cosmetic-tiers";
import { NAMEPLATES } from "@hypefy/core/nameplates";
import type { FrameCatalog } from "@hypefy/core/frames";
import { row, rows } from "@hypefy/core/query";

/**
 * Your style: the web's /settings/style StyleEditor, outside React. What
 * you can wear (core's `unlocked`, the rule owns_product enforces), what a
 * draft changed, the patch Save sends, and the words a refusal gets.
 */

export type Look = {
  name_font: string | null;
  name_glow: string | null;
  avatar_decoration: string | null;
  bubble_style: string | null;
  nameplate: string | null;
};
export const FIELDS = ["avatar_decoration", "name_font", "name_glow", "bubble_style", "nameplate"] as const;

export type StyleMe = Look & {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  avatar_hue: number | null;
  banner_id: string | null;
  banner_url: string | null;
  is_premium: boolean;
  is_verified: boolean;
};

export const STYLE_COLUMNS =
  "id, display_name, username, avatar_url, avatar_hue, banner_id, banner_url, is_premium, is_verified, name_font, name_glow, avatar_decoration, bubble_style, nameplate";

/** The name faces' labels, as the web's NAME_FONTS (a test holds them together). */
export const FACE_LABELS: Record<string, string> = {
  "font-script": "Script",
  "font-block": "Block",
  "font-retro": "Retro",
  "font-marker": "Marker",
  "font-pixel": "Pixel",
  "font-classic": "Classic",
};
/** Every name face is Premium, as on the web. */
export const FACE_TIER: Tier = "premium";

type Answer = { data: unknown; error: unknown };
type Builder = PromiseLike<Answer> & {
  select(columns: string): Builder;
  eq(column: string, value: unknown): Builder;
  update(patch: Record<string, unknown>): Builder;
  maybeSingle(): PromiseLike<Answer>;
};
export type StyleClient = { from(table: string): Builder };

export async function loadStyle(db: StyleClient, userId: string): Promise<{ me: StyleMe; owned: string[] } | null> {
  const [me, owned] = await Promise.all([
    db.from("profiles").select(STYLE_COLUMNS).eq("id", userId).maybeSingle(),
    db.from("purchases").select("product_id").eq("user_id", userId),
  ]);
  const profile = row<StyleMe>(me, "profiles");
  if (!profile) return null;
  return { me: profile, owned: rows<{ product_id: string }>(owned, "purchases").map((o) => o.product_id) };
}

export function lookOf(me: StyleMe): Look {
  return { name_font: me.name_font, name_glow: me.name_glow, avatar_decoration: me.avatar_decoration, bubble_style: me.bubble_style, nameplate: me.nameplate };
}

/** The fields the draft has changed from what is saved. */
export function changedFields(draft: Look, saved: Look): (typeof FIELDS)[number][] {
  return FIELDS.filter((f) => draft[f] !== saved[f]);
}

/** Only what changed goes to the database. */
export function patchFor(draft: Look, saved: Look): Partial<Look> {
  const patch: Partial<Look> = {};
  for (const f of changedFields(draft, saved)) Object.assign(patch, { [f]: draft[f] });
  return patch;
}

/** The web's Save label. */
export function saveLabel(count: number): string {
  return count === 1 ? "Save change" : `Save ${count} changes`;
}

/** Saves the patch; null when it went, else the web's words for the refusal. */
export async function saveLook(db: StyleClient, userId: string, patch: Partial<Look>): Promise<string | null> {
  const { error } = await db.from("profiles").update(patch).eq("id", userId);
  if (!error) return null;
  const message = typeof error === "object" && error && "message" in error ? String((error as { message: unknown }).message) : "";
  return message.includes("Not unlocked") ? "One of these isn't yours yet" : "Couldn't save. Try again.";
}

/** What each shelf offers you: only what you own, as the web's wardrobe. */
export function wardrobe(owned: string[], premium: boolean, catalog: FrameCatalog) {
  const has = (id: string, tier: Tier) => unlocked(tier, id, owned, premium);
  // Drawn and uploaded frames in one shelf, the code ones first, as the web's [...DECORATIONS, ...frames].
  const uploaded = Object.values(catalog).filter((f) => f.url && !DECORATIONS.some((d) => d.id === f.id));
  const frames = [...DECORATIONS, ...uploaded.map((f) => ({ id: f.id, label: f.label, tier: f.tier }))];
  const faces = Object.keys(FACE_LABELS).map((id) => ({ id, label: FACE_LABELS[id], tier: FACE_TIER }));
  return {
    frames: frames.filter((d) => has(d.id, d.tier)),
    faces: faces.filter((f) => has(f.id, f.tier)),
    glows: NAME_GLOWS.filter((g) => has(g.id, g.tier)),
    plates: NAMEPLATES.filter((n) => has(n.id, n.tier)),
  };
}
