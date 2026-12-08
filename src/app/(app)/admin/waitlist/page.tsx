import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { WaitlistInvites, type WaitlistRow } from "@/components/admin/WaitlistInvites";

/** Staff-only. Everyone else gets a 404, not a hint (as /admin/reports). */
export const dynamic = "force-dynamic";

/**
 * The waitlist from hypefy.chat, with a one-use invite for each person
 * (design A, 8 Dec 2026). The app has no email provider, so an invite is
 * copied and sent from staff's own email. admin_waitlist checks is_admin()
 * itself; the check here only decides between the page and a 404.
 */
export default async function AdminWaitlistPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/signin");

  // Fail closed: a failed lookup must not fall through into the list.
  const { data: isAdmin, error: meErr } = await supabase.rpc("is_admin");
  if (meErr || isAdmin !== true) notFound();

  const { data, error } = await supabase.rpc("admin_waitlist" as never);

  return (
    <>
      <PageHeader title="Waitlist" showBack />
      <div className="px-4 pb-10 pt-4">
        {error ? (
          <p className="rounded-2xl border border-border bg-surface p-4 text-sm text-muted">
            The waitlist can&rsquo;t be read yet. The database update for invite links (0234) has not been run.
          </p>
        ) : (
          <WaitlistInvites rows={(data ?? []) as WaitlistRow[]} />
        )}
      </div>
    </>
  );
}
