import { readStickerState, stickerError, EMPTY_STICKER_STATE, type StickerState } from "@hypefy/core/show-stickers";
import { HYPE_METER_AT, type ShowLayer, type SliderPayload } from "@hypefy/core/show-layers";

/**
 * The server calls behind a Show's quiz, Hype slider, countdown and Add yours, the same
 * ones the web's ShowStickers and ShowViewer make. Each takes its client so
 * the tests drive it.
 */

type Result = PromiseLike<{ data: unknown; error: unknown }>;

export type StickerClient = {
  rpc(fn: string, args: Record<string, unknown>): Result;
  from(table: "hypes"): {
    select(columns: "id"): {
      eq(column: "user_id", value: string): {
        eq(column: "target_type", value: "show"): {
          eq(column: "target_id", value: string): { maybeSingle(): Result };
        };
      };
    };
  };
};

/**
 * Whether a Show carries a slider, countdown or Add yours, the three
 * show_sticker_state covers (Add yours for its "N added" count).
 */
export function hasLive(layers: readonly ShowLayer[]): boolean {
  return layers.some((l) => l.type === "slider" || l.type === "countdown" || l.type === "addyours");
}

/** Whether a Show carries a Hype meter, so whether you hyped it is worth reading. */
export function hasMeter(layers: readonly ShowLayer[]): boolean {
  return layers.some((l) => l.type === "slider" && (l.payload as SliderPayload).hype === true);
}

/** Sliders, reminders and Add yours counts, in one call (web ShowViewer). */
export async function loadStickerState(client: StickerClient, showId: string): Promise<StickerState> {
  const { data, error } = await client.rpc("show_sticker_state", { p_show_id: showId });
  return error ? EMPTY_STICKER_STATE : readStickerState(data);
}

/** Whether you have hyped this Show (web ShowViewer's loadHype). */
export async function loadShowHyped(client: StickerClient, showId: string, viewerId: string | null): Promise<boolean> {
  if (!viewerId) return false;
  const { data, error } = await client
    .from("hypes")
    .select("id")
    .eq("user_id", viewerId)
    .eq("target_type", "show")
    .eq("target_id", showId)
    .maybeSingle();
  return !error && !!data;
}

/** A quiz answer: a vote on the poll machinery, final once given. */
export async function answerQuiz(
  client: StickerClient,
  showId: string,
  layerId: string,
  index: number,
  voters: number,
): Promise<{ ok: true; voters: number } | { ok: false; problem: string | null }> {
  const { data, error } = await client.rpc("cast_show_vote", { p_show_id: showId, p_layer_id: layerId, p_choice: index });
  if (error) return { ok: false, problem: stickerError(error) };
  const answer = data as { voters?: number } | null;
  return { ok: true, voters: typeof answer?.voters === "number" ? answer.voters : voters };
}

/** Where a finger on the slider's track puts the ★, 0 to 100. */
export function sliderAt(x: number, width: number, fallback: number): number {
  if (width <= 0) return fallback;
  return Math.round(Math.min(1, Math.max(0, x / width)) * 100);
}

/** Whether letting go here on a Hype meter hypes the Show: high enough, and not already. */
export function meterHypes(meter: boolean, hyped: boolean, value: number): boolean {
  return meter && !hyped && value >= HYPE_METER_AT;
}

/** A slider value sent; the average and count come back. */
export async function sendSlider(
  client: StickerClient,
  showId: string,
  layerId: string,
  value: number,
): Promise<{ ok: true; sent: { avg: number; count: number } } | { ok: false; problem: string | null }> {
  const { data, error } = await client.rpc("set_show_slider", { p_show_id: showId, p_layer_id: layerId, p_value: value });
  if (error) return { ok: false, problem: stickerError(error) };
  const d = data as { avg?: number; count?: number } | null;
  return { ok: true, sent: { avg: Number(d?.avg) || 0, count: Number(d?.count) || 0 } };
}

/**
 * Hypes the Show, never un-hypes it: a drag is a reading, not a switch
 * (web ShowSlider). Only called when meterHypes says so.
 */
export async function hypeShow(client: StickerClient, show: { id: string; user_id: string }): Promise<boolean> {
  const { data, error } = await client.rpc("toggle_hype", {
    p_target_type: "show",
    p_target_id: show.id,
    p_owner_id: show.user_id,
  });
  if (error) return false;
  return Boolean((data as { hyped?: unknown } | null)?.hyped);
}

/** Remind me, on or off; the server's answer is what is shown. */
export async function toggleReminder(
  client: StickerClient,
  showId: string,
  layerId: string,
): Promise<{ ok: true; on: boolean } | { ok: false }> {
  const { data, error } = await client.rpc("toggle_countdown_reminder", { p_show_id: showId, p_layer_id: layerId });
  return error ? { ok: false } : { ok: true, on: Boolean(data) };
}

/**
 * Answering an Add yours: the server lets you into the prompt's shared Show
 * and hands back its id, for the Show you are about to make (web
 * ShowAddYours's go). The web's two words for a refusal: a full prompt
 * (the server says "This prompt is full") and anything else.
 */
export async function joinAddYours(
  client: StickerClient,
  showId: string,
  layerId: string,
): Promise<{ ok: true; collabId: string } | { ok: false; problem: string }> {
  const { data, error } = await client.rpc("join_add_yours", { p_show_id: showId, p_layer_id: layerId });
  if (error || !data) {
    const message = (error as { message?: unknown } | null)?.message;
    return { ok: false, problem: typeof message === "string" && message.includes("full") ? "This one is full" : "Couldn't open it" };
  }
  return { ok: true, collabId: String(data) };
}

export type AddedClient = {
  from(table: "shows"): {
    select(columns: "id"): {
      eq(column: "collab_id", value: string): {
        order(column: "created_at", options: { ascending: false }): {
          limit(n: 1): { maybeSingle(): Result };
        };
      };
    };
  };
};

/**
 * The newest Show people added to a prompt, for the author's "See what
 * people added": the phone plays them as one reel (shows/reel.ts reads a
 * collab as one) where the web opens its Shared Show page. Null for none
 * yet, or a read that failed.
 */
export async function newestAdded(client: AddedClient, collabId: string): Promise<string | null> {
  const { data, error } = await client
    .from("shows")
    .select("id")
    .eq("collab_id", collabId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return null;
  const id = (data as { id?: unknown } | null)?.id;
  return typeof id === "string" ? id : null;
}
