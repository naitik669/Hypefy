import { createClient } from "@supabase/supabase-js";

/**
 * A client that keeps no session, for a code typed beside the live one. See
 * @hypefy/core/email-step. Not PKCE, so a reset link it asks for opens on any
 * device: see @hypefy/core/password-reset.
 */
export function createSideClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: "implicit", storageKey: "hypefy.side" },
  });
}
