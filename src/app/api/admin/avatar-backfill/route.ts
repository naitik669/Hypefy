import { NextResponse } from "next/server";
import sharp from "sharp";
import { AVATAR_SMALL_EDGE } from "@hypefy/core/avatar-variants";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { backfillAvatars } from "@/lib/avatar-backfill";

export const runtime = "nodejs";

/**
 * POST /api/admin/avatar-backfill — make the 384px copy for every profile
 * photo uploaded before PR 129 and point avatar_url at it (see
 * src/lib/avatar-backfill.ts). Staff only: it writes other people's rows
 * and files with the service key.
 */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "sign in first" }, { status: 401 });
  const { data: isAdmin, error: adminErr } = await supabase.rpc("is_admin");
  if (adminErr || isAdmin !== true) return NextResponse.json({ error: "not allowed" }, { status: 403 });

  const admin = createAdminClient();
  const bucket = admin.storage.from("avatars");
  const result = await backfillAvatars({
    async listProfiles() {
      const { data, error } = await admin.from("profiles").select("id, avatar_url").not("avatar_url", "is", null);
      if (error) throw new Error(`profiles: ${error.message}`);
      return data ?? [];
    },
    async download(path) {
      const { data, error } = await bucket.download(path);
      if (error || !data) return null;
      return new Uint8Array(await data.arrayBuffer());
    },
    async shrink(bytes) {
      // Same as the browser's copy at upload: longest edge 384, JPEG 85.
      const out = await sharp(bytes)
        .rotate()
        .resize({ width: AVATAR_SMALL_EDGE, height: AVATAR_SMALL_EDGE, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 85 })
        .toBuffer();
      return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
    },
    async upload(path, bytes) {
      const { error } = await bucket.upload(path, bytes, { upsert: true, cacheControl: "3600", contentType: "image/jpeg" });
      return !error;
    },
    publicUrl: (path) => bucket.getPublicUrl(path).data.publicUrl,
    async setUrl(id, from, to) {
      const { data, error } = await admin
        .from("profiles")
        .update({ avatar_url: to })
        .eq("id", id)
        .eq("avatar_url", from)
        .select("id");
      return !error && (data?.length ?? 0) === 1;
    },
  });
  console.info(`avatar-backfill done=${result.done.length} skipped=${result.skipped.length}`);
  return NextResponse.json(result);
}
