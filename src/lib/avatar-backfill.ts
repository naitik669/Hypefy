import { AVATAR_SMALL_MARKER } from "@hypefy/core/avatar-variants";

/**
 * Small copies for the profile photos uploaded before PR 129.
 *
 * Since 129 an avatar is stored twice and avatar_url points at the 384px
 * copy. Photos uploaded before it still point at the 1080px crop, and every
 * screen draws that file — the desktop rail paints it at 28px. Measured
 * 9 Dec 2026: 15 of the 18 profiles with a photo were still full size.
 *
 * This makes the missing small copy next to the full one, under the name
 * 129 would have given it, and points avatar_url at it. The full file is
 * left where it is, so avatarFullUrl() still finds it for the profile card
 * and photo viewer, and nothing that already works is rewritten. Run once by
 * staff from /admin/avatars; running it again does nothing to a profile
 * already done.
 *
 * Dependencies are arguments so the whole sequence can be driven in a test.
 */
export type BackfillDeps = {
  /** Profiles whose avatar_url is set, with their url. */
  listProfiles(): Promise<{ id: string; avatar_url: string | null }[]>;
  download(path: string): Promise<Uint8Array | null>;
  /** JPEG, longest edge at most AVATAR_SMALL_EDGE. */
  shrink(bytes: Uint8Array): Promise<Uint8Array>;
  upload(path: string, bytes: Uint8Array): Promise<boolean>;
  publicUrl(path: string): string;
  /** Set avatar_url only if it is still `from`: a photo changed meanwhile wins. */
  setUrl(id: string, from: string, to: string): Promise<boolean>;
};

export type BackfillResult = { done: string[]; skipped: { id: string; reason: string }[] };

const BUCKET_MARK = "/storage/v1/object/public/avatars/";

/** The storage path of an old, full-size avatar this can make a small copy of, or why not. */
export function oldAvatarPath(id: string, url: string | null): { path: string } | { reason: string } {
  if (!url) return { reason: "no photo" };
  const at = url.indexOf(BUCKET_MARK);
  if (at === -1) return { reason: "not in the avatars bucket" };
  const path = decodeURIComponent(url.slice(at + BUCKET_MARK.length).split(/[?#]/)[0]);
  if (path.includes(AVATAR_SMALL_MARKER)) return { reason: "already small" };
  if (!path.startsWith(`${id}/`)) return { reason: "not in the owner's folder" };
  // The small copy's name is the full one's with the marker before .jpg, and
  // avatarFullUrl() strips the marker to find the full one again. Any other
  // extension would leave it looking for a file that does not exist.
  if (!/\.jpe?g$/i.test(path)) return { reason: "not a .jpg" };
  return { path };
}

export function smallPathFor(fullPath: string): string {
  return fullPath.replace(/(\.jpe?g)$/i, `${AVATAR_SMALL_MARKER}$1`);
}

export async function backfillAvatars(deps: BackfillDeps): Promise<BackfillResult> {
  const result: BackfillResult = { done: [], skipped: [] };
  for (const p of await deps.listProfiles()) {
    const old = oldAvatarPath(p.id, p.avatar_url);
    if ("reason" in old) {
      if (old.reason !== "no photo" && old.reason !== "already small") result.skipped.push({ id: p.id, reason: old.reason });
      continue;
    }
    const bytes = await deps.download(old.path);
    if (!bytes) {
      result.skipped.push({ id: p.id, reason: "full photo could not be read" });
      continue;
    }
    const small = smallPathFor(old.path);
    if (!(await deps.upload(small, await deps.shrink(bytes)))) {
      result.skipped.push({ id: p.id, reason: "small copy could not be saved" });
      continue;
    }
    // Only after the file exists: a URL pointing at nothing would blank the face.
    if (!(await deps.setUrl(p.id, p.avatar_url!, deps.publicUrl(small)))) {
      result.skipped.push({ id: p.id, reason: "photo changed while this ran" });
      continue;
    }
    result.done.push(p.id);
  }
  return result;
}
