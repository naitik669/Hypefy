import { NextResponse } from "next/server";
import { createClient as createAdminClient, createClient as createTokenClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { bearerToken } from "@hypefy/core/account-delete";
import { ipRateLimited } from "@/lib/api-guard";
import { handleMediaRelease } from "@/lib/media-release-route";
import { releaseDeps } from "@/lib/media-release-server";

/**
 * POST /api/media/release — body { files: [{ bucket, path }] } or
 * { commentId }. Removes the caller's own content files that nothing uses
 * any more: what a deleted post, Shot, Show or comment, or a failed upload,
 * leaves behind. Every rule, and why, in src/lib/media-release-route.ts.
 *
 * Signed in by the session cookie on the web, or by an
 * `Authorization: Bearer <access token>` header from the phone, which has
 * no cookie the site can read (the phone deletes Shots too, and without
 * this their clip and poster stayed public). The rule is
 * /api/account/delete's: a bearer token, when sent, is the ONLY credential
 * considered, validated against GoTrue by getUser(token), and a bad one is
 * a 401, never a fall-through to a cookie that happens to ride along.
 */
export const runtime = "nodejs";

export async function POST(req: Request) {
  // A person deletes a few things an hour; this is a ceiling against a loop.
  if (ipRateLimited(req, 120, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  const token = bearerToken(req.headers.get("authorization"));
  const {
    data: { user },
  } = token
    ? await createTokenClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        auth: { persistSession: false },
      }).auth.getUser(token)
    : await (await createClient()).auth.getUser();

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
