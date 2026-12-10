import type { SupabaseClient } from "@supabase/supabase-js";
import type { DeletedComment, ReleaseDeps, Reference } from "@/lib/media-release-route";
import type { StoredFile } from "@hypefy/core/media-release";

/**
 * The real ReleaseDeps: the service-role client. Every read here throws on
 * a refused query, so a check that cannot answer counts as "in use" and
 * nothing is removed on a guess (see inUse in media-release-route).
 */
export function releaseDeps(admin: SupabaseClient, supabaseUrl: string): ReleaseDeps {
  return {
    async used(ref: Reference, url: string) {
      // "*", not "id": notes has no id column, and a refused count would read as
      // "in use" for every file, so nothing would ever be removed.
      const q = admin.from(ref.table).select("*", { count: "exact", head: true });
      const filtered =
        ref.op === "eq"
          ? q.eq(ref.column, url)
          : ref.op === "has"
            ? q.contains(ref.column, [url])
            : ref.op === "json"
              ? q.contains(ref.column, JSON.stringify([{ [ref.key]: url }]))
              : q.eq(ref.column, url).is("deleted_at", null);
      const { count, error } = await filtered;
      if (error) throw new Error(`${ref.table}.${ref.column}: ${error.message}`);
      return (count ?? 0) > 0;
    },

    async layerUrls() {
      const { data, error } = await admin.from("shows").select("layers").not("layers", "is", null);
      if (error) throw new Error(`shows.layers: ${error.message}`);
      return (data ?? []).map((r) => JSON.stringify((r as { layers: unknown }).layers));
    },

    publicUrl(file: StoredFile) {
      return `${supabaseUrl}/storage/v1/object/public/${file.bucket}/${file.path}`;
    },

    async remove(bucket: string, paths: string[]) {
      const { data, error } = await admin.storage.from(bucket).remove(paths);
      return { removed: data?.length ?? 0, error: error ? error.message : null };
    },

    async comment(id: string): Promise<DeletedComment | null> {
      const { data, error } = await admin
        .from("comments")
        .select("user_id, image_url, deleted_at, post_id, shot_id")
        .eq("id", id)
        .maybeSingle();
      if (error) throw new Error(`comments: ${error.message}`);
      if (!data) return null;
      const row = data as { user_id: string; image_url: string | null; deleted_at: string | null; post_id: string | null; shot_id: string | null };
      let parentOwnerId: string | null = null;
      const parent = row.post_id ? { t: "posts", id: row.post_id } : row.shot_id ? { t: "shots", id: row.shot_id } : null;
      if (parent) {
        const { data: p, error: pErr } = await admin.from(parent.t).select("user_id").eq("id", parent.id).maybeSingle();
        if (pErr) throw new Error(`${parent.t}: ${pErr.message}`);
        parentOwnerId = (p as { user_id?: string } | null)?.user_id ?? null;
      }
      return { imageUrl: row.image_url, deleted: !!row.deleted_at, authorId: row.user_id, parentOwnerId };
    },
  };
}
