import { NextResponse } from "next/server";
import { playEnv } from "@/lib/billing/google-play";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/billing/google — may the Android app offer the plans right now?
 *
 * The switch lives here rather than in the app, so buying can be turned off
 * for every phone at once without a release. It says one public fact and
 * nothing about anybody, so it asks for no sign-in.
 */
export function GET() {
  return NextResponse.json({ selling: playEnv()?.selling === true }, { headers: { "Cache-Control": "no-store" } });
}
