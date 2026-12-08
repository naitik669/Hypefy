"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { INVITE_COOKIE, claimRememberedInvite } from "@/lib/invite-link";

const REF_KEY = "hypefy_ref";

/**
 * Invisible referral plumbing, mounted once in the root layout.
 * 1. Capture: any page arrived at with ?ref=<username> stores the referrer.
 * 2. Claim: once a session exists, claim_referral credits the inviter
 *    (server-side guards: no self-referral, fresh accounts only, one-shot).
 * The stored ref is cleared after any claim attempt so it never re-fires.
 * 3. Invite links (0234): /i/<code> leaves the code in a cookie; once an
 *    account exists it is counted against the link with claim_invite. That
 *    is what credits the member who shared it, so the ?ref above is now only
 *    for links shared before invite links existed.
 */
export function ReferralTracker() {
  useEffect(() => {
    void claimRememberedInvite({
      read: () => readCookie(INVITE_COOKIE),
      forget: () => {
        document.cookie = `${INVITE_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
      },
      signedIn: async () => {
        const { data, error } = await createClient().auth.getUser();
        return !error && !!data.user;
      },
      claim: async (code) =>
        // Awaited inside claimRememberedInvite: a builder that is never
        // awaited sends nothing. Cast because the generated types predate 0234.
        await createClient().rpc("claim_invite" as never, { p_code: code } as never),
    }).catch(() => {});
  }, []);

  useEffect(() => {
    let ref: string | null = null;
    try {
      const fromUrl = new URLSearchParams(window.location.search).get("ref");
      if (fromUrl && /^[a-z0-9_.]{2,30}$/i.test(fromUrl)) {
        localStorage.setItem(REF_KEY, fromUrl.toLowerCase());
      }
      ref = localStorage.getItem(REF_KEY);
    } catch {
      return; // storage unavailable — skip quietly
    }
    if (!ref) return;

    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return; // not signed in yet — claim on a later visit
      await supabase.rpc("claim_referral", { p_ref_username: ref! });
      // One attempt per stored ref — server enforces correctness, we just
      // stop retrying (covers success, self-ref, expired, already-referred).
      try { localStorage.removeItem(REF_KEY); } catch {}
    });
  }, []);

  return null;
}

function readCookie(name: string): string | null {
  const hit = document.cookie
    .split("; ")
    .find((part) => part.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}
