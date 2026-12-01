/**
 * Which stored files a deleted post, Shot or Show leaves behind.
 *
 * Why. Deleting a post or a Show removed the row and never touched its
 * files, and deleting a Shot tried to but has silently removed nothing
 * since 23 Oct 2026 (0151 took away the read rule a browser delete needs).
 * The buckets are public, so content people deleted stayed online at its
 * URL. Measured 1 Dec 2026: 192 MB stranded in shot-media alone.
 *
 * Files are now released by the server (POST /api/media/release), which
 * removes a file only if it is the caller's own and nothing still uses it.
 * One Show on 1 Dec showed a photo straight from a post, so a file cannot
 * be assumed to belong to one row.
 *
 * This module only works out WHICH files: platform-free, no I/O.
 */

/** The buckets a release may touch: content people post. Never avatars, banners, chats. */
export const RELEASE_BUCKETS = ["post-images", "post-videos", "shot-media", "show-media", "comment-images"] as const;
export type ReleaseBucket = (typeof RELEASE_BUCKETS)[number];

export type StoredFile = { bucket: ReleaseBucket; path: string };

/** At most this many files in one request: a post is ten slots, each a file and a copy or poster. */
export const MAX_RELEASE_FILES = 30;

const PUBLIC = "/storage/v1/object/public/";

/** A path the storage API would treat as exactly this file: `<uid>/<name>`, no traversal, no query. */
const SAFE_PATH = /^[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/i;

/** The bucket and path a public storage URL names, or null for anything else. */
export function storedFileOf(url: string): StoredFile | null {
  const at = url.indexOf(PUBLIC);
  if (at === -1) return null;
  const rest = url.slice(at + PUBLIC.length).split(/[?#]/)[0];
  const slash = rest.indexOf("/");
  if (slash === -1) return null;
  const bucket = rest.slice(0, slash);
  let path: string;
  try {
    path = decodeURIComponent(rest.slice(slash + 1));
  } catch {
    return null;
  }
  if (!(RELEASE_BUCKETS as readonly string[]).includes(bucket)) return null;
  if (!SAFE_PATH.test(path) || path.includes("..")) return null;
  return { bucket: bucket as ReleaseBucket, path };
}

/** Is this a file the caller may release: an allowed bucket, a clean path, their own folder. */
export function isOwnFile(userId: string, file: { bucket?: unknown; path?: unknown }): file is StoredFile {
  if (typeof file.bucket !== "string" || typeof file.path !== "string") return false;
  if (!(RELEASE_BUCKETS as readonly string[]).includes(file.bucket)) return false;
  if (!SAFE_PATH.test(file.path) || file.path.includes("..")) return false;
  return file.path.split("/")[0].toLowerCase() === userId.toLowerCase();
}

/**
 * The grid copy stored beside a marked post photo (`…-g.jpg` → `…-g-t.jpg`,
 * see post-thumbs). Released with its photo: nothing references it by name.
 */
function companionsOf(file: StoredFile): StoredFile[] {
  if (file.bucket !== "post-images") return [];
  const m = /^(.*-g)\.(jpe?g|png|webp)$/i.exec(file.path);
  return m ? [{ bucket: "post-images", path: `${m[1]}-t.jpg` }] : [];
}

/** Every storage URL anywhere in a value: strings, arrays, objects (a post's `media`, say). */
export function storageUrlsIn(value: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 6 || value == null) return out;
  if (typeof value === "string") {
    if (value.includes(PUBLIC)) out.push(value);
  } else if (Array.isArray(value)) {
    for (const v of value) storageUrlsIn(v, out, depth + 1);
  } else if (typeof value === "object") {
    for (const v of Object.values(value as Record<string, unknown>)) storageUrlsIn(v, out, depth + 1);
  }
  return out;
}

/** The files a deleted row leaves behind: every storage URL it held, plus grid copies. Deduplicated. */
export function filesOf(row: unknown): StoredFile[] {
  const seen = new Set<string>();
  const out: StoredFile[] = [];
  const add = (f: StoredFile) => {
    const key = `${f.bucket}/${f.path}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(f);
  };
  for (const url of storageUrlsIn(row)) {
    const f = storedFileOf(url);
    if (!f) continue;
    add(f);
    for (const c of companionsOf(f)) add(c);
  }
  return out;
}

/** The photo a grid copy belongs to, in every form it may be stored under; empty for anything else. */
export function photosOfCompanion(file: StoredFile): StoredFile[] {
  if (file.bucket !== "post-images") return [];
  const m = /^(.*-g)-t\.jpg$/i.exec(file.path);
  if (!m) return [];
  return ["jpg", "jpeg", "png", "webp"].map((ext) => ({ bucket: "post-images" as const, path: `${m[1]}.${ext}` }));
}
