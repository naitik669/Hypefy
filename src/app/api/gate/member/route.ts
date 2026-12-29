import { NextResponse } from "next/server";
import { tolerate } from "@hypefy/core/query";
import { GATE_COOKIE, GATE_MAX_AGE, expectedToken } from "@/lib/invite-gate";
import { createClient } from "@/lib/supabase/server";

/**
 * Lets a signed-in member past the invite wall on a browser that never had
 * the code.
 *
 * "Invite only" is about who can join, and they already have. The reset page
 * asks for this: its link may open on any device, and without it a person who
 * had just set a new password was sent Home and met "Invite only" there.
 */
export async function POST() {
  const code = process.env.APP_INVITE_CODE;
  if (!code) return NextResponse.json({ ok: true });

  // getUser, not getSession: the auth server vouches for it, not the cookie.
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  // Google at /signin makes an account for anybody. Until its profile is
  // finished that is somebody joining, which is what the code is for.
  if (data.user.app_metadata?.provider === "google") {
    const profile = tolerate(
      await supabase.from("profiles").select("profile_completed").eq("id", data.user.id).maybeSingle(),
      "whether a Google account is finished",
    );
    if (!profile?.profile_completed) return NextResponse.json({ error: "invite_required" }, { status: 403 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(GATE_COOKIE, await expectedToken(code), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: GATE_MAX_AGE,
  });
  return res;
}
