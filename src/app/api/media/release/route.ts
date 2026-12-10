import { NextResponse } from "next/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { ipRateLimited } from "@/lib/api-guard";
import { handleMediaRelease } from "@/lib/media-release-route";
import { releaseDeps } from "@/lib/media-release-server";

/**
 * POST /api/media/release — body { files: [{ bucket, path }] } or
 * { commentId }. Removes the caller's own content files that nothing uses
 * any more: what a deleted post, Shot, Show or comment, or a failed upload,
 * leaves behind. Every rule, and why, in src/lib/media-release-route.ts.
 */
export const runtime = "nodejs";

export async function POST(req: Request) {
  // A person deletes a few things an hour; this is a ceiling against a loop.
  if (ipRateLimited(req, 120, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (user && (!url || !serviceKey)) {
    console.error("media-release status=503 error=no_service_key");
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }

  let body: unknown = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }

  try {
    const admin = url && serviceKey ? createAdminClient(url, serviceKey, { auth: { persistSession: false } }) : null;
    const answer = await handleMediaRelease({
      userId: user?.id ?? null,
      body,
      deps: releaseDeps(admin!, url ?? ""),
    });
    console.info(
      `media-release status=${answer.status}` +
        ("removed" in answer.body ? ` removed=${answer.body.removed} kept=${answer.body.kept}` : ` error=${answer.body.error}`),
    );
    return NextResponse.json(answer.body, { status: answer.status });
  } catch (e) {
    console.error(`media-release status=500 error=${e instanceof Error ? e.message : "unknown"}`);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
