import { redirect } from "next/navigation";
import { tolerate } from "@hypefy/core/query";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { InviteLinkCard, type Joiner } from "@/components/growth/InviteLinkCard";

export const dynamic = "force-dynamic";

/**
 * Invite friends (design A, 8 Dec 2026): one link per member that lets five
 * people past the invite wall and credits them. my_invite makes the link the
 * first time it is asked for.
 *
 * If the function is not there (0234 not yet run on the database), the page
 * still offers the old profile link rather than an error, so the Settings row
 * never leads somewhere broken.
 */
export default async function InviteFriendsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/signin");

  const [{ data: rows, error }, profRes] = await Promise.all([
    supabase.rpc("my_invite" as never),
    supabase.from("profiles").select("username, display_name, avatar_url, avatar_hue").eq("id", user.id).maybeSingle(),
  ]);
  // For the pass and the fallback share link; the page works without it.
  const prof = tolerate(profRes, "invite page profile") as
    | { username: string | null; display_name: string | null; avatar_url: string | null; avatar_hue: number | null }
    | null;
  const row = !error && Array.isArray(rows) ? (rows as InviteRowData[])[0] : undefined;

  return (
    <>
      <PageHeader title="Invite friends" showBack />
      <div className="px-4 pb-10 pt-4">
        <InviteLinkCard
          code={row?.code ?? null}
          left={row ? Math.max(0, row.max_uses - row.uses) : 0}
          max={row?.max_uses ?? 0}
          joined={row?.joined ?? []}
          username={prof?.username ?? null}
          name={prof?.display_name ?? null}
          avatarUrl={prof?.avatar_url ?? null}
          hue={prof?.avatar_hue ?? 200}
        />
      </div>
    </>
  );
}

type InviteRowData = { code: string; max_uses: number; uses: number; joined: Joiner[] };
