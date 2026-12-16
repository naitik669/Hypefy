import { readLayers, type ShowLayer } from "@hypefy/core/show-layers";

/**
 * The Add yours sticker, carried from the Show you answered onto your own:
 * the web's lib/show-carry, for the phone.
 *
 * Joining hands back a collab id, and the Show creator on the other side of
 * the navigation puts the same sticker, in the place it was, at the angle it
 * was, in the look it was, on the new picture. That is what makes the answer
 * read as part of the same thread rather than a Show that mentions another.
 *
 * Held in memory here, keyed by collab id, where the web keeps it in
 * sessionStorage. A platform difference, not a design one: the phone has no
 * sessionStorage, and the app's JS lives as long as the web's tab does, so a
 * module-level map survives the one navigation it has to and nothing more.
 * Not a route param, for the web's reason: it is a whole layer.
 */

const held = new Map<string, unknown>();

/**
 * Remember this sticker for the Show the viewer is about to make. The tint
 * goes, as on the web: Ambient takes its colour from the picture underneath,
 * and that picture is about to be a different one.
 */
export function carryLayer(collabId: string, layer: ShowLayer): void {
  const { tint: _ambient, ...rest } = layer;
  void _ambient;
  held.set(collabId, rest);
}

/**
 * The sticker waiting for this collab, if there is one, and forget it either
 * way. Validated on the way out with the layer model's only validator, and
 * only ever an Add yours sticker.
 */
export function takeCarried(collabId: string): ShowLayer[] {
  if (!held.has(collabId)) return [];
  const value = held.get(collabId);
  held.delete(collabId);
  const [layer] = readLayers([value]);
  // The web strips an Ambient tint again here, because its sessionStorage
  // can be edited between the two; this map is written by carryLayer
  // alone, which has already dropped it.
  return layer && layer.type === "addyours" ? [layer] : [];
}
