import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { bearerToken } from "@hypefy/core/account-delete";
import { getPrivateProfile } from "@hypefy/core/profile";
import { admobUnit, mayShowAppAds } from "@/lib/admob";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const answer = (unit: string | null) => NextResponse.json({ unit }, { headers: { "Cache-Control": "no-store" } });

/**
 * GET /api/ads/context — the ad unit the Android app may use for this person,
 * or null for none.
 *
 * Only the conclusion leaves: not their age, not their country, and not which
 * of the two said no. Anything that goes wrong is a no.
 */
export async function GET(req: NextRequest) {
  // First, so that while ads are off this costs nobody anything.
  const unit = admobUnit();
  if (!unit) return answer(null);

  const token = bearerToken(req.headers.get("authorization"));
  if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Asked as the reader: my_private_profile() answers only about the caller,
  // and a bad token gets nothing back.
  const asReader = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const mine = await getPrivateProfile(asReader).catch(() => null);
  const country = req.headers.get("x-vercel-ip-country");
  return answer(mayShowAppAds({ country, dateOfBirth: mine?.dateOfBirth }) ? unit : null);
}
