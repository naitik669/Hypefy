import type { StoredFile } from "@hypefy/core/media-release";
import { tolerate } from "@hypefy/core/query";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/supabase";
import { siteOrigin } from "@/site";
import { releaseOnServer } from "./release";

/**
 * Files a publish uploaded and then could not use, handed to the site's
 * /api/media/release with this phone's token: the `release` the create
 * screens pass to publishShot, publishPhoneShow and publishPost. Fire and
 * forget, as the web's discardUploaded: an orphan is a wasted megabyte,
 * and a throw here would hide the failure the person needs to see.
 */
export function giveBackUploads(files: StoredFile[]): void {
  void (async () => {
    let token: string | null = null;
    try {
      const { session } = tolerate<{ session: Session | null }>(await supabase.auth.getSession(), "session");
      token = session?.access_token ?? null;
    } catch {
      return;
    }
    await releaseOnServer({ fetch: (url, init) => fetch(url, init), origin: siteOrigin(), token, files });
  })();
}
