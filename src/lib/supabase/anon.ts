import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

/**
 * A client that is always signed out: the anon key, no cookies, no session.
 *
 * For link previews. A chat app fetches a preview signed out, but the picture
 * is cached and served to everyone who receives the link, so it must never be
 * drawn with the session of whoever happened to ask first: a private
 * account's follower opening the image URL would otherwise put that account's
 * post into the cache for strangers. Reading as anon makes RLS decide, the
 * same answer for every caller.
 *
 * Reads are cached by Next for an hour (PREVIEW_TTL), so a busy group chat
 * costs one read per hour, not one per member.
 */
export const PREVIEW_TTL = 3600;

export function createAnonClient() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch: (input, init) => fetch(input, { ...init, next: { revalidate: PREVIEW_TTL } }),
      },
    },
  );
}
