import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ipRateLimited } from "@/lib/api-guard";
import { must } from "@hypefy/core/query";
import { handleBannerCompress } from "@/lib/banner-compress-route";
import { encodeWebp, readGifInfo } from "@/lib/banner-compress-sharp";

/**
 * POST /api/banner/compress — body: { path } of a GIF banner the caller has
 * just uploaded to their own folder. Re-encodes it as animated WebP under
 * 1.5 MB, stores that beside it, removes the GIF and answers with the new
 * URL. Any failure leaves the GIF in place, so the banner still works.
 * Why, with measurements, in src/lib/banner-compress.ts.
 */
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  // Each call is seconds of CPU. A person sets a banner a few times an hour
  // at most; this is a ceiling against a loop, not a quota.
  if (ipRateLimited(req, 20, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // A refused read must not pass for "not Premium": that would answer a
  // paying member 403 and log nothing. Say so instead; the GIF stays either way.
  let isPremium = false;
  if (user) {
    try {
      const row = must(
        await supabase.from("profiles").select("is_premium").eq("id", user.id).maybeSingle(),
        "banner-compress premium check",
      );
      isPremium = !!row?.is_premium;
    } catch (e) {
      console.error(`banner-compress status=503 error=${e instanceof Error ? e.message : "profile_read_failed"}`);
      return NextResponse.json({ error: "profile_read_failed" }, { status: 503 });
    }
  }

  let path: unknown = null;
  try {
    path = ((await req.json()) as { path?: unknown })?.path;
  } catch {
    path = null;
  }

  const answer = await handleBannerCompress({
    userId: user?.id ?? null,
    isPremium,
    path,
    storage: supabase.storage.from("banners"),
    readInfo: readGifInfo,
    encode: encodeWebp,
  });
  console.info(
    `banner-compress status=${answer.status}` +
      ("url" in answer.body ? ` from=${answer.body.from} bytes=${answer.body.bytes} q=${answer.body.quality}` : ` error=${answer.body.error}`),
  );
  return NextResponse.json(answer.body, { status: answer.status });
}
