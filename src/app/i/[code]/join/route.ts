import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { attemptAllowed } from "@/lib/api-guard";
import { GATE_COOKIE, GATE_MAX_AGE, expectedToken } from "@/lib/invite-gate";
import {
  INVITE_COOKIE,
  INVITE_COOKIE_MAX_AGE,
  INVITE_TRIES,
  INVITE_WINDOW_SECONDS,
  decideInvite,
} from "@/lib/invite-link";

/**
 * The Join button on an invite page (/i/<code>, 0234/0236). An open code lets the visitor past the
 * invite wall and sends them to sign up; anything else lands on the wall,
 * which says the invite has been used. See src/lib/invite-link.ts.
 */
export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params;
  const supabase = await createClient();

  const decision = await decideInvite(raw, {
    allowed: () => attemptAllowed(request, "invite", INVITE_TRIES, INVITE_WINDOW_SECONDS),
    isOpen: async (code) => {
      const { data, error } = await supabase.rpc("invite_is_open" as never, { p_code: code } as never);
      return !error && data === true;
    },
    gateToken: async () => {
      const configured = process.env.APP_INVITE_CODE;
      return configured ? expectedToken(configured) : null;
    },
  });

  const url = new URL(request.url);
  if (decision.kind !== "open") {
    url.pathname = "/gate";
    url.search = decision.kind === "slow-down" ? "?invite=slow" : "?invite=used";
    return NextResponse.redirect(url, 303);
  }

  url.pathname = "/signup";
  url.search = "";
  const res = NextResponse.redirect(url, 303);
  const secure = process.env.NODE_ENV === "production";
  if (decision.gateToken) {
    res.cookies.set(GATE_COOKIE, decision.gateToken, {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/",
      maxAge: GATE_MAX_AGE,
    });
  }
  // Read by the page once an account exists, to count the sign-up.
  res.cookies.set(INVITE_COOKIE, decision.code, {
    httpOnly: false,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: INVITE_COOKIE_MAX_AGE,
  });
  return res;
}
