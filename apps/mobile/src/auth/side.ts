import { createClient } from "@supabase/supabase-js";
import { supabaseAnonKey, supabaseUrl } from "@/supabase";

/**
 * A client that keeps no session, for a code typed beside the live one. The
 * web's src/lib/supabase/side.ts. Not PKCE, so a reset link it asks for opens
 * on any device: see @hypefy/core/password-reset.
 */
export function createSideClient() {
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: "implicit" },
  });
}
