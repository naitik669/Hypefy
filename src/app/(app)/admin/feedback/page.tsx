import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { FeedbackInbox, type FeedbackRow } from "@/components/admin/FeedbackInbox";

/**
 * The suggestion inbox. Admins only: everyone else gets a 404, not a hint.
 *
 * Web only, by Naitik's decision on 1 Dec 2026 ("web first"): a deliberate
 * exception to the parity rule. The admin portal is not planned for the
 * Expo app at all.
 *
 * The gate that matters is in the database. admin_list_feedback() refuses
 * anyone who is not an admin, and the feedback table has no policies and no
 * grants, so this page's own check only decides between a 404 and a list.
 */
export const dynamic = "force-dynamic";

export default async function AdminFeedbackPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/signin");

  // Fail closed: a failed lookup must not fall through into the inbox.
  const { data: isAdmin, error: meErr } = await supabase.rpc("is_admin");
  if (meErr || isAdmin !== true) notFound();

  const { data, error } = await supabase.rpc("admin_list_feedback", { p_limit: 200 });
  if (error) notFound();

  const rows: FeedbackRow[] = (data ?? []).map((r) => ({
    id: r.id,
    kind: r.kind,
    body: r.body,
    build: r.build,
    platform: r.platform,
    fromPath: r.from_path,
    status: r.status,
    note: r.staff_note,
    handledAt: r.handled_at,
    handledBy: r.handled_by_username,
    at: r.created_at,
    username: r.username,
    displayName: r.display_name,
  }));

  return (
    <>
      <PageHeader title="Suggestion inbox" showBack />
      <FeedbackInbox rows={rows} />
    </>
  );
}
