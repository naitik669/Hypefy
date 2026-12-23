import { createClient } from "@supabase/supabase-js";
import { supabaseAnonKey, supabaseUrl } from "@/supabase";

/** A client that keeps no session, for a code typed beside the live one. The web's src/lib/supabase/side.ts. */
export function createSideClient() {
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
