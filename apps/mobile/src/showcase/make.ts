import { tolerate } from "@hypefy/core/query";
import { MAX_SHOW_MB } from "@hypefy/core/poster-frames";
import { baseMime, isAllowedVideo, isVideoFile, isVideoUrl, uploadContentType } from "@hypefy/core/video-mime";
import type { PhotoBucket } from "../create/photo-prep";
import type { UploadVideo } from "../create/shot";

/**
 * Making a Showcase board on the phone: the web's ShowcaseEditor
 * (src/components/showcase/ShowcaseEditor.tsx) and the reads of its page
 * (src/app/(app)/showcase/new/page.tsx). Name it, tap things in the order
 * they should play, Create.
 *
 * Without React or native modules, so the tests drive it.
 *
 * Forced differences, by platform:
 * - An uploaded photo is written as a JPEG fitted inside the web's 2048px
 *   box, as every phone photo is (create/photo-prep.ts says why: supabase-js
 *   uploads zero bytes from a React Native file object). So any picture the
 *   gallery hands over is accepted, HEIC included, where the web refuses
 *   what a browser can't show. Its path keeps the web's "jpeg" extension.
 * - An uploaded clip streams from disk to a signed upload URL, as a phone
 *   Show does (create/show.ts).
 * - Shows are asked for their poster_url as well. The web draws a video's
 *   first frame with a <video> per tile; the phone would need a player per
 *   tile, so it draws the poster, or the Showcase glyph without one.
 */

/** The web's name box: `e.target.value.slice(0, 40)`. */
export const NAME_MAX = 40;

/** The web's toasts, word for word. */
export const MAKE_WORDS = {
  noName: "Give it a name",
  empty: "Add at least one thing",
  blocked: "One of those images can't be posted",
  upload: "An upload failed — nothing was created",
  board: "Couldn't create that Showcase",
  items: "Couldn't add those items",
} as const;

/** The web page's reads, plus poster_url on Shows (see above). */
export const MAKE_SHOW_COLUMNS = "id, media_url, poster_url, caption, created_at";
export const MAKE_SHOT_COLUMNS = "id, media_url, poster_url, caption, created_at";
/** The web page fetches 60 of each: "a profile has tens of these, not thousands". */
export const MAKE_LIMIT = 60;

/** A file from the gallery, chosen to go straight into the board. */
export type UploadFile = {
  uri: string;
  name: string;
  mime: string | null;
  size: number;
  width: number;
  height: number;
  isVideo: boolean;
};

/** What the board will contain, in the order it was chosen. */
export type Pick =
  | { kind: "show" | "shot"; id: string; thumb: string | null; isVideo: boolean }
  | { kind: "upload"; id: string; thumb: string | null; isVideo: boolean; file: UploadFile };

/** A Shot or Show of yours that could go in. Shots first, as on the web. */
export type Tile = { kind: "show" | "shot"; id: string; thumb: string | null; isVideo: boolean; label: string | null };

type ShowRow = { id: string; media_url: string; poster_url?: string | null; caption: string | null };
type ShotRow = { id: string; media_url: string; poster_url: string | null; caption: string | null };

/**
 * The web's tiles. `thumb` is what the phone can draw as a picture, or null
 * for the glyph: a Shot's poster (its clip has no picture), a Show's photo
 * or its poster.
 */
export function makeableTiles(shots: ShotRow[], shows: ShowRow[]): Tile[] {
  return [
    ...shots.map((s) => ({
      kind: "shot" as const,
      id: s.id,
      thumb: s.poster_url ?? null,
      isVideo: !s.poster_url,
      label: s.caption,
    })),
    ...shows.map((s) => {
      const isVideo = isVideoUrl(s.media_url);
      return {
        kind: "show" as const,
        id: s.id,
        thumb: isVideo ? (s.poster_url ?? null) : s.media_url,
        isVideo,
        label: s.caption,
      };
    }),
  ];
}

/** Tapping a tile: on the end if it was not chosen, out if it was. */
export function togglePick(prev: Pick[], next: Pick): Pick[] {
  const at = prev.findIndex((p) => p.kind === next.kind && p.id === next.id);
  return at === -1 ? [...prev, next] : prev.filter((_, i) => i !== at);
}

/** 1-based place in the board, or 0 when not chosen: the number on the tile. */
export function orderOf(picks: Pick[], kind: Pick["kind"], id: string): number {
  return picks.findIndex((p) => p.kind === kind && p.id === id) + 1;
}

/**
 * The web's words for a file that can't go in, or null. The real numbers,
 * not "too large", as the web says why.
 */
export function uploadProblem(file: UploadFile): string | null {
  const type = file.mime ?? "";
  if (file.isVideo || isVideoFile({ type, name: file.uri })) {
    if (!isAllowedVideo({ type, name: file.uri })) return `${file.name} isn't a supported format`;
  } else if (type && !baseMime(type).startsWith("image/")) {
    return `${file.name} isn't a supported format`;
  }
  if (file.size > MAX_SHOW_MB * 1024 * 1024) {
    return `${file.name} is ${Math.round(file.size / 1024 / 1024)}MB — the limit is ${MAX_SHOW_MB}MB`;
  }
  return null;
}

/** An upload's id, as the web's (`name-size-lastModified`), from what the phone has. */
export function uploadId(file: UploadFile): string {
  return `${file.name}-${file.size}-${file.uri}`;
}

type Result = PromiseLike<{ data: unknown; error: unknown }>;
type Chain = Result & {
  select(columns: string): Chain;
  eq(column: string, value: string): Chain;
  order(column: string, options: { ascending: boolean }): Chain;
  limit(n: number): Chain;
};
export type MakeableClient = { from(table: "shows" | "shots"): Chain };

/** Everything of yours that can go in a board, newest first, as the web page reads it. */
export async function loadMakeable(client: MakeableClient, userId: string): Promise<Tile[]> {
  const [shows, shots] = await Promise.all([
    client.from("shows").select(MAKE_SHOW_COLUMNS).eq("user_id", userId).order("created_at", { ascending: false }).limit(MAKE_LIMIT),
    client.from("shots").select(MAKE_SHOT_COLUMNS).eq("user_id", userId).order("created_at", { ascending: false }).limit(MAKE_LIMIT),
  ]);
  return makeableTiles(
    (tolerate(shots, "showcase shots") ?? []) as ShotRow[],
    (tolerate(shows, "showcase shows") ?? []) as ShowRow[],
  );
}

export type MakeClient = {
  rpc(fn: string, args: Record<string, unknown>): Result;
  storage: {
    from(bucket: string): PhotoBucket & {
      createSignedUploadUrl(path: string): PromiseLike<{
        data: { signedUrl: string } | null;
        error: { message: string } | null;
      }>;
    };
  };
  from(table: "showcases" | "showcase_items"): {
    insert(row: Record<string, unknown> | Record<string, unknown>[]): Result & {
      select(columns: "id"): { single(): PromiseLike<{ data: { id: string } | null; error: unknown }> };
    };
    delete(): { eq(column: "id", value: string): Result };
  };
};

/** The uploads' bucket: a Showcase upload lives with the Shows. */
export const MAKE_BUCKET = "show-media";

/**
 * The web's create(): the blocklist check on every photo before anything is
 * stored, the uploads next (a board with half its contents missing is worse
 * than none), the board, its items in tap order, and the board taken away
 * again if its items don't go in.
 */
export async function createBoard(
  client: MakeClient,
  args: {
    userId: string;
    title: string;
    picks: Pick[];
    /** A photo as the JPEG bytes to store and its hash (null: we do not know). */
    preparePhoto(file: UploadFile): Promise<{ bytes: ArrayBuffer; hash: string | null }>;
    upload: UploadVideo;
    now?: () => number;
  },
): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  const now = args.now ?? Date.now;
  const name = args.title.trim();
  if (!name) return { ok: false, message: MAKE_WORDS.noName };
  if (args.picks.length === 0) return { ok: false, message: MAKE_WORDS.empty };

  // Photos ready and checked before a single byte is stored. Passes on an
  // error, as the web's check does, but not silently (tolerate logs it).
  const photos = new Map<string, ArrayBuffer>();
  for (const p of args.picks) {
    if (p.kind !== "upload" || p.isVideo) continue;
    let ready: { bytes: ArrayBuffer; hash: string | null };
    try {
      ready = await args.preparePhoto(p.file);
    } catch {
      return { ok: false, message: MAKE_WORDS.upload };
    }
    photos.set(p.id, ready.bytes);
    if (!ready.hash) continue;
    const blocked = tolerate(await client.rpc("check_media", { p_hash: ready.hash }), "check_media");
    if (blocked) return { ok: false, message: MAKE_WORDS.blocked };
  }

  const bucket = client.storage.from(MAKE_BUCKET);
  const uploaded = new Map<string, string>();
  for (const p of args.picks) {
    if (p.kind !== "upload") continue;
    const bytes = photos.get(p.id);
    const contentType = bytes
      ? "image/jpeg"
      : uploadContentType({ type: p.file.mime ?? "", name: p.file.uri }, "video/mp4");
    const ext = (contentType.split("/")[1] ?? "bin").replace("quicktime", "mov");
    const path = `${args.userId}/showcase-${now()}-${uploaded.size}.${ext}`;
    if (bytes) {
      const up = await bucket.upload(path, bytes, { contentType, upsert: false });
      if (up.error) return { ok: false, message: MAKE_WORDS.upload };
    } else {
      const signed = await bucket.createSignedUploadUrl(path);
      if (signed.error || !signed.data) return { ok: false, message: MAKE_WORDS.upload };
      const sent = await args.upload(signed.data.signedUrl, p.file.uri, contentType);
      if (!sent.ok) return { ok: false, message: MAKE_WORDS.upload };
    }
    uploaded.set(p.id, bucket.getPublicUrl(path).data.publicUrl);
  }

  const made = await client.from("showcases").insert({ user_id: args.userId, title: name }).select("id").single();
  if (made.error || !made.data) return { ok: false, message: MAKE_WORDS.board };
  const boardId = made.data.id;

  const rows = args.picks.map((p, i) => ({
    showcase_id: boardId,
    kind: p.kind,
    position: i,
    show_id: p.kind === "show" ? p.id : null,
    shot_id: p.kind === "shot" ? p.id : null,
    media_url: p.kind === "upload" ? (uploaded.get(p.id) ?? null) : null,
  }));
  const items = await client.from("showcase_items").insert(rows);
  if (items.error) {
    // A named but empty board would be a puzzle on the profile, so it goes
    // with the failure, as on the web.
    await client.from("showcases").delete().eq("id", boardId);
    return { ok: false, message: MAKE_WORDS.items };
  }
  return { ok: true, id: boardId };
}
