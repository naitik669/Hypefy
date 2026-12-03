import { createClient } from "@/lib/supabase/client";
import { forgetIdentity } from "@/lib/e2ee/store";
import { removeSavedAccount, type SavedAccount } from "@/lib/saved-accounts";

/**
 * Signs this browser in as a saved account. The phone's hold-to-switch
 * (AccountSwitchPad) and the desktop rail's account card both come through
 * here, so the two cannot drift.
 *
 * "expired": the refresh token is dead. The entry and its keys are dropped
 * rather than leaving a tile that fails every time it is chosen; the caller
 * says so. "ok": the caller then navigates hard (window.location), because
 * every server component on the page was rendered for the previous user.
 */
export async function switchToSavedAccount(account: SavedAccount): Promise<"ok" | "expired"> {
  const supabase = createClient();
  const { error } = await supabase.auth.setSession({
    access_token: account.accessToken,
    refresh_token: account.refreshToken,
  });
  if (error) {
    removeSavedAccount(account.userId);
    void forgetIdentity(account.userId);
    return "expired";
  }
  return "ok";
}
