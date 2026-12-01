import {
  MAX_RELEASE_FILES,
  isOwnFile,
  photosOfCompanion,
  storedFileOf,
  type StoredFile,
} from "@hypefy/core/media-release";

/**
 * What POST /api/media/release does, with everything it touches passed in,
 * so every refusal and every removal is tested by calling it.
 *
 * It removes files with the service key, so RLS is NOT what protects them
 * here: the checks below are. A file is removed only if
 *   - it is in one of the content buckets (never avatars, banners, chats),
 *   - it sits in the caller's own folder (or, for a deleted comment, in the
 *     folder of the comment's author, and the caller is somebody
 *     delete_comment would have let delete it),
 *   - and no row anywhere still uses it.
 * A request naming even one file that is not the caller's touches nothing.
 *
 * Why the last check: a Show can show a photo straight from a post (one did
 * on 1 Dec 2026), so deleting the post must not blank the Show.
 */

/** One place a stored file's URL can be used. */
export type Reference =
  | { table: string; column: string; op: "eq" }
  | { table: string; column: string; op: "has" }
  | { table: string; column: string; op: "json"; key: string }
  | { table: string; column: string; op: "eq_live" };

/**
 * Every column that can hold a content file's URL, read from the live schema
 * on 1 Dec 2026 (every text, text[] and jsonb column in public). Messages
 * are left out on purpose: a reply or a share quotes the file, it does not
 * keep it alive, which is also what the Show reaper has always done.
 * Shows' `layers` are checked separately (see ReleaseDeps.layerUrls).
 */
export const REFERENCES: Reference[] = [
  { table: "posts", column: "image_url", op: "eq" },
  { table: "posts", column: "image_urls", op: "has" },
  { table: "posts", column: "media", op: "json", key: "url" },
  { table: "posts", column: "media", op: "json", key: "poster" },
  { table: "scheduled_posts", column: "image_url", op: "eq" },
  { table: "scheduled_posts", column: "image_urls", op: "has" },
  { table: "scheduled_posts", column: "media", op: "json", key: "url" },
  { table: "scheduled_posts", column: "media", op: "json", key: "poster" },
  { table: "shots", column: "media_url", op: "eq" },
  { table: "shots", column: "poster_url", op: "eq" },
  { table: "scheduled_shots", column: "media_url", op: "eq" },
  { table: "scheduled_shots", column: "poster_url", op: "eq" },
  { table: "shows", column: "media_url", op: "eq" },
  { table: "shows", column: "poster_url", op: "eq" },
  { table: "showcase_items", column: "media_url", op: "eq" },
  { table: "showcase_items", column: "poster_url", op: "eq" },
  { table: "showcases", column: "cover_url", op: "eq" },
  { table: "collections", column: "cover_url", op: "eq" },
  { table: "notes", column: "image_url", op: "eq" },
  { table: "diary_archive", column: "image_url", op: "eq" },
  { table: "profiles", column: "avatar_url", op: "eq" },
  { table: "profiles", column: "banner_url", op: "eq" },
  { table: "conversations", column: "avatar_url", op: "eq" },
  // A deleted comment keeps its row (soft delete): only a live one counts.
  { table: "comments", column: "image_url", op: "eq_live" },
];

export type DeletedComment = {
  imageUrl: string | null;
  deleted: boolean;
  authorId: string;
  /** Owner of the post or Shot it sits on, who may also delete it (0134). */
  parentOwnerId: string | null;
};

export type ReleaseDeps = {
  /** Does any row in `ref` use `url`? Throws if it cannot tell. */
  used(ref: Reference, url: string): Promise<boolean>;
  /** Every Show's layers, each as text, to search for a URL. */
  layerUrls(): Promise<string[]>;
  publicUrl(file: StoredFile): string;
  /** Remove, answering how many actually went. */
  remove(bucket: string, paths: string[]): Promise<{ removed: number; error: string | null }>;
  comment(id: string): Promise<DeletedComment | null>;
};

export type ReleaseAnswer =
  | { status: 200; body: { removed: number; kept: number } }
  | { status: 400 | 401 | 403 | 404 | 409 | 502; body: { error: string } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Is the file used anywhere? Any check that fails counts as "yes": never remove on a guess. */
async function inUse(file: StoredFile, deps: ReleaseDeps, layers: () => Promise<string[]>): Promise<boolean> {
  // A grid copy lives exactly as long as its photo.
  const forms = [file, ...photosOfCompanion(file)];
  for (const f of forms) {
    const url = deps.publicUrl(f);
    try {
      if ((await layers()).some((text) => text.includes(url))) return true;
      for (const ref of REFERENCES) {
        if (await deps.used(ref, url)) return true;
      }
    } catch (e) {
      // Kept, and said out loud: a check that keeps failing would otherwise
      // keep every file forever and look exactly like "in use".
      console.error(`media-release check failed, kept ${f.bucket}/${f.path}: ${e instanceof Error ? e.message : e}`);
      return true;
    }
  }
  return false;
}

export async function handleMediaRelease({
  userId,
  body,
  deps,
}: {
  userId: string | null;
  body: unknown;
  deps: ReleaseDeps;
}): Promise<ReleaseAnswer> {
  if (!userId) return { status: 401, body: { error: "unauthorized" } };
  const b = (body ?? {}) as { files?: unknown; commentId?: unknown };

  let files: StoredFile[];
  if (b.commentId !== undefined) {
    if (typeof b.commentId !== "string" || !UUID.test(b.commentId)) return { status: 400, body: { error: "bad_request" } };
    const c = await deps.comment(b.commentId);
    if (!c) return { status: 404, body: { error: "not_found" } };
    // The same people delete_comment lets delete it, and only once it is.
    if (c.authorId !== userId && c.parentOwnerId !== userId) return { status: 403, body: { error: "not_yours" } };
    if (!c.deleted) return { status: 409, body: { error: "not_deleted" } };
    const f = c.imageUrl ? storedFileOf(c.imageUrl) : null;
    // The image must be the comment author's own upload in comment-images.
    files = f && f.bucket === "comment-images" && isOwnFile(c.authorId, f) ? [f] : [];
  } else {
    if (!Array.isArray(b.files) || b.files.length === 0 || b.files.length > MAX_RELEASE_FILES) {
      return { status: 400, body: { error: "bad_request" } };
    }
    for (const f of b.files) {
      if (!f || typeof f !== "object" || !isOwnFile(userId, f as { bucket?: unknown; path?: unknown })) {
        return { status: 403, body: { error: "not_yours" } };
      }
    }
    const seen = new Set<string>();
    files = (b.files as StoredFile[])
      .map((f) => ({ bucket: f.bucket, path: f.path }))
      .filter((f) => {
        const k = `${f.bucket}/${f.path}`;
        return seen.has(k) ? false : (seen.add(k), true);
      });
  }

  let cached: Promise<string[]> | null = null;
  const layers = () => (cached ??= deps.layerUrls());

  const free: StoredFile[] = [];
  for (const f of files) if (!(await inUse(f, deps, layers))) free.push(f);

  const byBucket = new Map<string, string[]>();
  for (const f of free) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.path]);
  let removed = 0;
  for (const [bucket, paths] of byBucket) {
    const r = await deps.remove(bucket, paths);
    if (r.error) return { status: 502, body: { error: "remove_failed" } };
    removed += r.removed;
  }
  return { status: 200, body: { removed, kept: files.length - free.length } };
}
