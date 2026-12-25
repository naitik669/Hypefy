import { tolerate } from "@hypefy/core/query";
import type { Session } from "@supabase/supabase-js";
import { releaseOnServer } from "@/media/release";
import { siteOrigin } from "@/site";
import { supabase } from "@/supabase";

/** A deleted row's photos and clips, through the site. Never blocks or undoes the delete. */
export async function releaseRow(row: unknown): Promise<void> {
  const { session } = tolerate<{ session: Session | null }>(await supabase.auth.getSession(), "session");
  await releaseOnServer({
    fetch: (url, init) => fetch(url, init),
    origin: siteOrigin(),
    token: session?.access_token ?? null,
    row,
  });
}
