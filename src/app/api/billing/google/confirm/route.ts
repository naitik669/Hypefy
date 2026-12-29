import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { createClient } from "@supabase/supabase-js";
import { bearerToken } from "@hypefy/core/account-delete";
import { guardApi } from "@/lib/api-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { applyPlayPurchase, playApi, playEnv, PlayError } from "@/lib/billing/play-store";

export const runtime = "nodejs";

/**
 * POST /api/billing/google/confirm { purchaseToken } — the phone bought (or
 * restored) a plan.
 *
 * Phone only, so only an access token is accepted: there is no website page
 * that could send this, and no cookie to weigh against it.
 */
export async function POST(req: NextRequest) {
  const token = bearerToken(req.headers.get("authorization"));
  if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const blocked = await guardApi("billing", req);
  if (blocked) return blocked;

  const env = playEnv();
  if (!env) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  const body = await req.json().catch(() => null);
  const purchaseToken = body?.purchaseToken;
  if (typeof purchaseToken !== "string" || !purchaseToken || purchaseToken.length > 2000) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const asCaller = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false },
  });
  const { data: { user }, error: refused } = await asCaller.auth.getUser(token);
  if (refused || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const outcome = await applyPlayPurchase({ admin: createAdminClient(), api: playApi(env) }, purchaseToken, user.id);
    if (outcome.kind === "someone_else") return NextResponse.json({ error: "someone_else" }, { status: 409 });
    if (outcome.kind === "ignored") return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ plan: outcome.plan, status: outcome.status });
  } catch (err) {
    // Google says it has never heard of this purchase: a made-up token.
    if (err instanceof PlayError && (err.status === 400 || err.status === 404 || err.status === 410)) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
    Sentry.captureException(err, { tags: { route: "billing-google-confirm" } });
    return NextResponse.json({ error: "try_again" }, { status: 502 });
  }
}
