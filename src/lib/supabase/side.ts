import { createClient } from "@supabase/supabase-js";

/** A client that keeps no session, for a code typed beside the live one. See @hypefy/core/email-step. */
export function createSideClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "hypefy.side" },
  });
}
