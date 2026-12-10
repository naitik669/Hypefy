import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { MessagesHeader } from "@/components/messages/MessagesHeader";
import { MessagesInbox } from "@/components/messages/MessagesInbox";
import { DesktopInboxPane } from "@/components/messages/DesktopInboxPane";
import { loadInboxRows } from "@/app/(app)/messages/load-rows";
import { toVaultOverview } from "@/lib/chat-vault";
import { toDiaryEntries } from "@/lib/diary";
import { tolerate } from "@hypefy/core/query";

/** A phone or tablet browser, from its user agent. */
const HANDHELD = /Mobi|Android|iPhone|iPad|iPod/i;

/**
 * The list half of Messages' desktop two panes (DesktopInboxPane).
 *
 * Server-rendered like the inbox page, so the list's live updates — which
 * call router.refresh() — refresh it too. Skipped for a phone's user agent:
 * a phone never shows the pane, and would otherwise pay for the inbox query
 * on every chat it opens. A tablet that reports a desktop agent gets the
 * rows but not the pane, which globals.css shows only with a mouse.
 */
export default async function MessagesLayout({ children }: { children: React.ReactNode }) {
  const ua = (await headers()).get("user-agent") ?? "";
  if (HANDHELD.test(ua)) return <>{children}</>;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return <>{children}</>;

  const [meRes, rows, overviewRes, notesRes] = await Promise.all([
    supabase.from("profiles").select("display_name, username, avatar_hue, avatar_url").eq("id", user.id).maybeSingle(),
    loadInboxRows(supabase, user.id, "normal"),
    supabase.rpc("vault_overview"),
    // Today's UpDates, for the strip under the tabs: without them the arrow
    // opened an empty strip on the desktop (10 Dec, "the UpDates aren't
    // visible"). The same read as the phone's inbox page.
    supabase.rpc("get_notes"),
  ]);
  // All optional: without them the pane shows "You", no Vault row and no UpDates.
  const me = tolerate(meRes, "messages pane profile");
  const overviewRows = tolerate(overviewRes, "messages pane vault overview");
  const pages = toDiaryEntries((tolerate(notesRes, "messages pane updates") ?? []) as never);
  const profile = me as {
    display_name: string | null;
    username: string | null;
    avatar_hue: number | null;
    avatar_url: string | null;
  } | null;

  return (
    <>
      <DesktopInboxPane>
        <MessagesHeader
          currentUserId={user.id}
          name={profile?.display_name ?? profile?.username ?? "You"}
          username={profile?.username ?? null}
          avatarUrl={profile?.avatar_url ?? null}
          hue={profile?.avatar_hue ?? 280}
        />
        <MessagesInbox
          rows={rows}
          currentUserId={user.id}
          vault={toVaultOverview(overviewRows)}
          pages={pages}
          me={{
            name: profile?.display_name ?? profile?.username ?? "You",
            hue: profile?.avatar_hue ?? 280,
            avatarUrl: profile?.avatar_url ?? null,
          }}
          floatingPages={false}
        />
      </DesktopInboxPane>
      {children}
    </>
  );
}
