import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { secretMatches } from "@/lib/api-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { applyPlayPurchase, playApi, playEnv, PlayError, tokenInNotification } from "@/lib/billing/google-play";

export const runtime = "nodejs";

/**
 * POST /api/billing/google/notify?key=… — Google saying a purchase changed:
 * renewed, failed, cancelled, refunded, or bought while the app was closed.
 *
 * The message is a nudge, not news. Only its purchase token is read, and the
 * state comes from asking Google about that token, so a forged message could
 * at most make the server look up something true. The key in the address
 * (Pub/Sub's push can only be given an address) keeps strangers from making
 * it look things up all day.
 *
 * Any answer but 2xx makes Pub/Sub send it again, which is what an outage
 * wants and a message that can never apply does not.
 */
export async function POST(req: NextRequest) {
  const env = playEnv();
  if (!env || !env.notifySecret) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  if (!secretMatches(req.nextUrl.searchParams.get("key"), env.notifySecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const token = tokenInNotification(await req.json().catch(() => null));
  if (!token) return NextResponse.json({ ok: true, ignored: true });

  try {
    const outcome = await applyPlayPurchase({ admin: createAdminClient(), api: playApi(env) }, token, null);
    return NextResponse.json({ ok: true, ignored: outcome.kind !== "applied" });
  } catch (err) {
    // Expired more than 60 days ago: Google no longer answers about it.
    if (err instanceof PlayError && (err.status === 404 || err.status === 410)) {
      return NextResponse.json({ ok: true, ignored: true });
    }
    Sentry.captureException(err, { tags: { route: "billing-google-notify" } });
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
