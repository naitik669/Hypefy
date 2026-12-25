import { parseAlbum } from "@hypefy/core/chat-album";
import { readSticker, stickerUrl } from "@hypefy/core/stickers";
import { msgSnippet } from "@/lib/chat-thread";
import { isEncrypted } from "@/lib/e2ee/chat";

/**
 * What the reports queue shows of the thing reported: the copy the database
 * took when the report was filed (report_evidence, 0246).
 *
 * Web only: the reports queue is on the web by decision (1 Dec 2026).
 */
export type Evidence = {
  kind: string;
  body: string | null;
  metadata: unknown;
  image_url: string | null;
  said_at: string;
};

export type EvidenceView = {
  /** The words, to be read as written. */
  text: string | null;
  /** What it was, when the words alone do not say: "Voice note", "Sticker". */
  label: string | null;
  photos: string[];
  videos: string[];
  voice: { url: string; duration?: number; peaks?: number[] } | null;
  file: { url: string; name: string } | null;
  /** The post or Shot it shared. */
  shared: string | null;
};

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

/** Voice notes and documents pack their address into JSON; old ones are the bare address. */
function unpack(body: string | null): Record<string, unknown> {
  if (!body) return {};
  try {
    return obj(JSON.parse(body));
  } catch {
    return { url: body };
  }
}

/** Never throws: a body that is not what its kind says still gets a label. */
export function evidenceView(e: Evidence): EvidenceView {
  const view: EvidenceView = { text: null, label: null, photos: [], videos: [], voice: null, file: null, shared: null };
  const meta = obj(e.metadata);

  if (isEncrypted(e.body)) return { ...view, label: "Encrypted. It can't be read here." };

  switch (e.kind) {
    case "text":
      return { ...view, text: e.body };
    case "spotlight_page": {
      const track = obj(meta.track);
      const song = [str(track.title), str(track.artist)].filter(Boolean).join(" · ");
      return { ...view, text: e.body || null, label: song ? `Song: ${song}` : null, photos: e.image_url ? [e.image_url] : [] };
    }
    case "image":
    case "gif":
      return e.body ? { ...view, photos: [e.body] } : { ...view, label: msgSnippet(e) };
    case "video":
      return e.body ? { ...view, videos: [e.body] } : { ...view, label: "Video" };
    case "album": {
      const album = parseAlbum(e.body);
      if (!album) break;
      return {
        ...view,
        text: album.caption || null,
        photos: album.items.filter((i) => i.type === "image").map((i) => i.url),
        videos: album.items.filter((i) => i.type === "video").map((i) => i.url),
      };
    }
    case "voice": {
      const v = unpack(e.body);
      const url = str(v.url);
      if (!url) break;
      return {
        ...view,
        voice: {
          url,
          duration: typeof v.duration === "number" ? v.duration : undefined,
          peaks: Array.isArray(v.peaks) ? (v.peaks as number[]) : undefined,
        },
      };
    }
    case "document": {
      const v = unpack(e.body);
      const url = str(v.url);
      if (!url) break;
      return { ...view, file: { url, name: str(v.name) ?? "Document" } };
    }
    case "post":
    case "shot": {
      const id = str(e.kind === "post" ? meta.post_id : meta.shot_id);
      return { ...view, label: `Shared a ${e.kind === "post" ? "post" : "Shot"}`, shared: id ? (e.kind === "post" ? `/p/${id}` : `/shots/${id}`) : null };
    }
    case "oneshot":
      return { ...view, label: "View-once photo. It can't be opened again." };
    case "sticker": {
      const sticker = readSticker(e);
      if (!sticker) break;
      return { ...view, photos: [stickerUrl(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", sticker.path)] };
    }
  }
  return { ...view, label: msgSnippet(e) };
}
