import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { ReportsQueue, type ReportRow } from "@/components/admin/ReportsQueue";
import { one } from "@/lib/supabase/typed";
import { tolerate } from "@hypefy/core/query";
import type { Evidence } from "@/lib/report-evidence";

/** Owner-only moderation queue. Everyone else gets a 404, not a hint. */
export const dynamic = "force-dynamic";

/** Which table holds each reportable content type, and its author column. */
const SOURCE: Record<string, { table: string; author: string }> = {
  post: { table: "posts", author: "user_id" },
  shot: { table: "shots", author: "user_id" },
  show: { table: "shows", author: "user_id" },
  comment: { table: "comments", author: "user_id" },
  message: { table: "messages", author: "sender_id" },
};

export default async function AdminReportsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/signin");

  // Fail closed: a failed lookup must not fall through into the queue.
  const { data: isAdmin, error: meErr } = await supabase.rpc("is_admin");
  if (meErr || isAdmin !== true) notFound();

  const [{ data: content }, { data: messages }, { data: sla }] = await Promise.all([
    supabase
      .from("reports")
      .select("id, target_type, target_id, reason, details, status, created_at, acknowledged_at, reporter_id, reporter:profiles!reports_reporter_id_fkey(username, display_name)")
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("message_reports")
      .select("id, message_id, conversation_id, reason, details, status, created_at, acknowledged_at, reporter:profiles!message_reports_reporter_id_fkey(username, display_name)")
      .order("created_at", { ascending: false })
      .limit(100),
    // Where the queue stands against the timeframes published on
    // /grievance. Shown at the top, because a commitment nobody can see is
    // a commitment nobody meets.
    supabase.rpc("report_sla"),
  ]);

  // Resolve usernames for profile-target reports so "View target" links to a
  // real /u/<username> route instead of /u/<uuid> (which 404s).
  const profileTargetIds = [
    ...new Set((content ?? []).filter((r: any) => r.target_type === "profile").map((r: any) => r.target_id as string)),
  ];
  const usernameById = new Map<string, string>();
  if (profileTargetIds.length > 0) {
    const { data: targets } = await supabase
      .from("profiles").select("id, username").in("id", profileTargetIds);
    (targets ?? []).forEach((p: any) => { if (p.username) usernameById.set(p.id, p.username); });
  }

  /**
   * What was said, for the two kinds of report whose subject an admin cannot
   * go and look at: a message in a chat they are not in, and a Spotlight page
   * gone in a day. A copy taken when it was reported (0246), and only of that
   * one message. A failed read is said on the page: a report with its words
   * missing must not look like a report that had none.
   */
  const evidence = new Map<string, Evidence & { author_id: string }>();
  const EVIDENCE = "report_id, message_report_id, author_id, kind, body, metadata, image_url, said_at";
  const pageReportIds = (content ?? []).filter((r) => r.target_type === "spotlight_page").map((r) => r.id);
  const messageReportIds = (messages ?? []).map((r) => r.id);
  const none = { data: [], error: null };
  const kept = await Promise.all([
    pageReportIds.length ? supabase.from("report_evidence").select(EVIDENCE).in("report_id", pageReportIds) : none,
    messageReportIds.length ? supabase.from("report_evidence").select(EVIDENCE).in("message_report_id", messageReportIds) : none,
  ]);
  const evidenceFailed = kept.some((k) => k.error);
  for (const e of kept.flatMap((k) => k.data ?? [])) {
    const { report_id, message_report_id, ...rest } = e;
    evidence.set((report_id ?? message_report_id) as string, rest);
  }

  /**
   * Look up each reported item's author and whether it is already removed.
   *
   * Without the author there is nobody to suspend, which is the difference
   * between a queue that can act on a repeat offender and one that can only
   * keep deleting their output. Batched per table rather than per report —
   * a hundred reports must not be a hundred round trips.
   *
   * Admins can see removed rows (the policies in 0055 allow it), so the
   * "already removed" state is readable here.
   */
  const authorById = new Map<string, string>();       // target id -> author id
  const removedIds = new Set<string>();
  const commentParent = new Map<string, string>();    // comment id -> post id

  const byType = new Map<string, string[]>();
  for (const r of (content ?? []) as any[]) {
    if (!SOURCE[r.target_type]) continue;
    const list = byType.get(r.target_type) ?? [];
    list.push(r.target_id);
    byType.set(r.target_type, list);
  }
  // Null once the message itself is gone, by its chat's timer or with the chat.
  const messageIds = (messages ?? []).map((r) => r.message_id).filter((id): id is string => !!id);
  if (messageIds.length > 0) byType.set("message", [...(byType.get("message") ?? []), ...messageIds]);

  await Promise.all(
    [...byType.entries()].map(async ([type, ids]) => {
      const src = SOURCE[type];
      if (!src || ids.length === 0) return;
      const cols =
        type === "comment"
          ? `id, ${src.author}, removed_at, post_id`
          : `id, ${src.author}, removed_at`;
      // The table name is dynamic, which the generated relation union cannot
      // express; SOURCE is a closed map so the value is always a real table.
      const { data } = await (supabase.from as (t: string) => any)(src.table)
        .select(cols)
        .in("id", [...new Set(ids)]);
      for (const row of (data ?? []) as any[]) {
        if (row[src.author]) authorById.set(row.id, row[src.author]);
        if (row.removed_at) removedIds.add(row.id);
        if (type === "comment" && row.post_id) commentParent.set(row.id, row.post_id);
      }
    }),
  );

  // Sticker packs (0224) are granted to nobody, so they are looked up through
  // the admin-only admin_sticker_packs (0225): the code for View target, the
  // name for the row, and the maker, who is who a suspension applies to.
  const packIds = [
    ...new Set(
      ((content ?? []) as { target_type: string; target_id: string }[])
        .filter((r) => r.target_type === "sticker_pack")
        .map((r) => r.target_id),
    ),
  ];
  const packById = new Map<string, { code: string; name: string }>();
  if (packIds.length > 0) {
    const data = tolerate(await supabase.rpc("admin_sticker_packs", { p_ids: packIds }), "reported sticker packs");
    for (const p of data ?? []) {
      packById.set(p.id, { code: p.code, name: p.name });
      if (p.owner_id) authorById.set(p.id, p.owner_id);
      if (p.deleted_at) removedIds.add(p.id);
    }
  }

  // A profile report's "author" is the reported account itself.
  for (const r of (content ?? []) as any[]) {
    if (r.target_type === "profile") authorById.set(r.target_id, r.target_id);
  }

  // One lookup for every author involved: their handle, and whether they are
  // already suspended, so the button reads Suspend or Unsuspend correctly.
  const authorIds = [...new Set([...authorById.values(), ...[...evidence.values()].map((e) => e.author_id)])];
  const authorMeta = new Map<string, { username: string | null; suspended: boolean }>();
  if (authorIds.length > 0) {
    const { data } = await supabase
      .from("profiles")
      .select("id, username, suspended_at, suspended_until")
      .in("id", authorIds);
    const now = Date.now();
    for (const p of (data ?? []) as any[]) {
      authorMeta.set(p.id, {
        username: p.username ?? null,
        suspended:
          !!p.suspended_at &&
          (!p.suspended_until || new Date(p.suspended_until).getTime() > now),
      });
    }
  }

  // A page lasts a day. Whether it is still up is not readable here (it may be
  // for close friends only), so Remove is offered for that day, and says so if
  // the page has come down.
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.now();

  const decorate = (reportId: string, targetId: string | null) => {
    const said = evidence.get(reportId);
    const authorId = said?.author_id ?? (targetId ? authorById.get(targetId) : null) ?? null;
    const meta = authorId ? authorMeta.get(authorId) : undefined;
    return {
      authorId,
      authorUsername: meta?.username ?? null,
      authorSuspended: meta?.suspended ?? false,
      removed: !!targetId && removedIds.has(targetId),
      evidence: said ? { kind: said.kind, body: said.body, metadata: said.metadata, image_url: said.image_url, said_at: said.said_at } : null,
      // Nothing left to take down: the page ended, or the message was deleted.
      gone: said?.kind === "spotlight_page" ? now - new Date(said.said_at).getTime() > DAY : !targetId,
    };
  };

  const rows: ReportRow[] = [
    ...(content ?? []).map((r: any) => ({
      id: r.id,
      table: "reports" as const,
      targetType: r.target_type as string,
      targetId: r.target_id as string,
      targetUsername: r.target_type === "profile" ? usernameById.get(r.target_id) ?? null : null,
      commentPostId: r.target_type === "comment" ? commentParent.get(r.target_id) ?? null : null,
      packCode: r.target_type === "sticker_pack" ? packById.get(r.target_id)?.code ?? null : null,
      packName: r.target_type === "sticker_pack" ? packById.get(r.target_id)?.name ?? null : null,
      reason: r.reason,
      details: r.details,
      status: r.status,
      at: r.created_at,
      // A null reporter_id is a system flag, not a missing person: the
      // upload check raised it (0159). Saying "automated check" would read as a
      // data problem rather than as what it is.
      reporter: r.reporter_id === null
        ? "unknown"
        : one(r.reporter)?.username ?? one(r.reporter)?.display_name ?? "unknown",
      acknowledgedAt: r.acknowledged_at ?? null,
      ...decorate(r.id, r.target_id),
    })),
    ...(messages ?? []).map((r: any) => ({
      id: r.id,
      table: "message_reports" as const,
      targetType: "message",
      targetId: (r.message_id ?? "") as string,
      reason: r.reason,
      details: r.details,
      status: r.status,
      at: r.created_at,
      reporter: one(r.reporter)?.username ?? one(r.reporter)?.display_name ?? "unknown",
      acknowledgedAt: r.acknowledged_at ?? null,
      ...decorate(r.id, r.message_id),
    })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));

  return (
    <>
      <PageHeader title="Reports queue" showBack />
      <ReportsQueue rows={rows} sla={Array.isArray(sla) ? sla[0] ?? null : sla ?? null} evidenceFailed={evidenceFailed} />
    </>
  );
}
