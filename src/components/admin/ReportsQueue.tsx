"use client";

import { useState } from "react";
import Link from "next/link";
import { ShieldCheck, Check, XCircle, Trash2, Ban, Undo2, Clock } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/ToastProvider";
import { ReportEvidence } from "@/components/admin/ReportEvidence";
import { REPORT_LABELS, type ReportTarget } from "@hypefy/core/safety";
import type { Evidence } from "@/lib/report-evidence";

export type ReportRow = {
  id: string;
  table: "reports" | "message_reports";
  targetType: string;
  targetId: string;
  targetUsername?: string | null;
  /** A reported message or Spotlight page, as it stood when it was reported. */
  evidence?: Evidence | null;
  /** The original is no longer there to take down. */
  gone?: boolean;
  /** For sticker pack reports: the pack's code and name, from admin_sticker_packs (0225). */
  packCode?: string | null;
  packName?: string | null;
  /** For comment reports: the post the comment lives on, resolved server-side. */
  commentPostId?: string | null;
  /** The author of the reported thing — who a suspension would apply to. */
  authorId?: string | null;
  authorUsername?: string | null;
  authorSuspended?: boolean;
  removed?: boolean;
  reason: string | null;
  details: string | null;
  status: string;
  at: string;
  reporter: string;
  /** When a human first took this in hand. Null means nobody has. */
  acknowledgedAt?: string | null;
};

/** What can be taken down from here. */
const REMOVABLE = new Set(["post", "shot", "show", "comment", "message", "sticker_pack", "spotlight_page"]);
/** Taken down for good: there is no restore for these. */
const NO_RESTORE = new Set(["sticker_pack", "spotlight_page"]);

function targetHref(r: ReportRow): string | null {
  switch (r.targetType) {
    case "post": return `/p/${r.targetId}`;
    case "shot": return `/shots/${r.targetId}`;
    // The route exists; this case simply was not written, so every reported
    // Show had a dead "View target".
    case "show": return `/shows/${r.targetId}`;
    // A comment is not a route. The post carrying it is, and ?comment= opens
    // the thread on that exact row.
    case "comment": return r.commentPostId ? `/p/${r.commentPostId}?comment=${r.targetId}` : null;
    case "profile": return r.targetUsername ? `/u/${r.targetUsername}` : null;
    // No link for a message or a group: a moderator is not in that chat, so
    // it opened "not found". What was reported is on the row itself.
    // Opens for a link pack. A people-only pack reads as "can't be opened"
    // there even for an admin; its name and maker are on the row instead.
    case "sticker_pack": return r.packCode ? `/stickers/p/${r.packCode}` : null;
    default: return null;
  }
}

function timeAgo(iso: string) {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/**
 * The moderation queue.
 *
 * It used to do exactly one thing: PATCH a status string straight onto the
 * report row. So a report could be marked "resolved" while the content it
 * reported was still up, nothing recorded who resolved it, and there was no
 * way to act on a repeat offender at all.
 *
 * Every action now goes through a SECURITY DEFINER RPC that checks is_admin()
 * and writes to moderation_actions, so the queue cannot do anything the
 * database has not agreed to and every decision leaves a trail.
 */
/** What report_sla() returns: where the queue stands against /grievance. */
export type ReportSla = {
  open_total: number;
  unacknowledged_over_24h: number;
  open_over_15_days: number;
  oldest_open_hours: number;
};

/**
 * The published timeframes, against the queue as it actually is.
 *
 * /grievance commits to acknowledging within 24 hours and disposing within
 * fifteen days. Those are promises somebody has to keep, and until now
 * nothing showed whether they were being kept — so this sits at the top of
 * the queue rather than in a report nobody opens.
 *
 * Silent when there is nothing to say. A banner that is always there is
 * furniture, and stops being read.
 */
function SlaBanner({ sla }: { sla: ReportSla | null }) {
  if (!sla || (sla.unacknowledged_over_24h === 0 && sla.open_over_15_days === 0)) return null;
  const days = Math.floor(sla.oldest_open_hours / 24);
  return (
    <div className="mx-3 mb-3 rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3">
      <p className="text-sm font-bold text-danger">Past the published timeframes</p>
      <ul className="mt-1 flex flex-col gap-0.5 text-xs text-foreground/80">
        {sla.unacknowledged_over_24h > 0 && (
          <li>
            {sla.unacknowledged_over_24h} not acknowledged within 24 hours
          </li>
        )}
        {sla.open_over_15_days > 0 && (
          <li>{sla.open_over_15_days} still open after 15 days</li>
        )}
        <li className="text-faint">
          Oldest open report: {days > 0 ? `${days} days` : `${sla.oldest_open_hours} hours`}
        </li>
      </ul>
    </div>
  );
}

export function ReportsQueue({
  rows,
  sla = null,
  evidenceFailed = false,
}: {
  rows: ReportRow[];
  sla?: ReportSla | null;
  /** The copies could not be read. Said, or it would look as if there were none. */
  evidenceFailed?: boolean;
}) {
  const supabase = createClient();
  const toast = useToast();
  const [statusById, setStatusById] = useState<Map<string, string>>(
    () => new Map(rows.map((r) => [r.id, r.status])),
  );
  const [removedById, setRemovedById] = useState<Map<string, boolean>>(
    () => new Map(rows.map((r) => [r.id, !!r.removed])),
  );
  const [suspendedByAuthor, setSuspendedByAuthor] = useState<Map<string, boolean>>(
    () => new Map(rows.flatMap((r) => (r.authorId ? [[r.authorId, !!r.authorSuspended] as const] : []))),
  );
  const [ackedById, setAckedById] = useState<Map<string, boolean>>(
    () => new Map(rows.map((r) => [r.id, !!r.acknowledgedAt])),
  );
  const [busy, setBusy] = useState<string | null>(null);

  async function setStatus(r: ReportRow, status: "resolved" | "dismissed") {
    if (busy) return;
    setBusy(r.id);
    const prev = statusById.get(r.id) ?? r.status;
    setStatusById((m) => new Map(m).set(r.id, status));
    const { error } = await supabase.rpc("admin_resolve_report", {
      p_table: r.table,
      p_id: r.id,
      p_status: status,
    });
    setBusy(null);
    if (error) {
      setStatusById((m) => new Map(m).set(r.id, prev));
      toast(error.message, "error");
    }
  }

  /**
   * Take a report in hand, without deciding it yet.
   *
   * Idempotent in the database: the first admin to click owns it and a
   * second click does not move the clock, because an acknowledgement time
   * that drifts is not a measurement.
   */
  async function acknowledge(r: ReportRow) {
    if (busy) return;
    setBusy(r.id);
    setAckedById((m) => new Map(m).set(r.id, true));
    const { error } = await supabase.rpc("admin_acknowledge_report", { p_table: r.table, p_id: r.id });
    setBusy(null);
    if (error) {
      setAckedById((m) => new Map(m).set(r.id, false));
      toast(error.message, "error");
    }
  }

  async function removeContent(r: ReportRow) {
    if (busy) return;
    setBusy(r.id);
    // A pack is not a row admin_remove_content knows: it has its own
    // takedown (0225), which deletes the pack and keeps its stickers.
    // A Spotlight page has its own too (0246): it is whatever that person has
    // up, so it goes only if it is still the page that was reported.
    const { error } = r.targetType === "spotlight_page"
      ? await supabase.rpc("admin_remove_spotlight_page", { p_report_id: r.id, p_reason: r.reason as string })
      : r.targetType === "sticker_pack"
      ? await supabase.rpc("admin_remove_sticker_pack", {
          p_pack_id: r.targetId,
          p_reason: r.reason as string,
          p_report_id: (r.table === "reports" ? r.id : null) as string,
        })
      : await supabase.rpc("admin_remove_content", {
          p_target_type: r.targetType,
          p_target_id: r.targetId,
          // The generated types mark arguments without a default as non-null;
          // the reason is nullable in SQL.
          p_reason: r.reason as string,
          p_report_id: r.id,
        });
    setBusy(null);
    if (error) {
      toast(error.message, "error");
      return;
    }
    setRemovedById((m) => new Map(m).set(r.id, true));
    // The RPC resolves the linked report itself, so reflect that here rather
    // than leaving the row looking untouched.
    setStatusById((m) => new Map(m).set(r.id, "resolved"));
    toast("Content removed, author notified", "success");
  }

  async function restoreContent(r: ReportRow) {
    if (busy) return;
    setBusy(r.id);
    const { error } = await supabase.rpc("admin_restore_content", {
      p_target_type: r.targetType,
      p_target_id: r.targetId,
    });
    setBusy(null);
    if (error) {
      toast(error.message, "error");
      return;
    }
    setRemovedById((m) => new Map(m).set(r.id, false));
    toast("Content restored", "success");
  }

  async function suspend(r: ReportRow) {
    if (!r.authorId || busy) return;
    // Indefinite by default. A reason is required, because it is what the
    // suspended person is shown.
    const reason = window.prompt(
      `Suspend @${r.authorUsername ?? "this account"}?\n\nThey'll see this reason, and can't post, comment, message or follow until it's lifted.`,
      r.reason ?? "Breaking the community guidelines",
    );
    if (reason === null) return;
    setBusy(r.id);
    const { error } = await supabase.rpc("admin_suspend_user", {
      p_user_id: r.authorId,
      p_reason: (reason.trim() || null) as string,
      // null = indefinite, which is what the RPC expects.
      p_days: null as unknown as number,
    });
    setBusy(null);
    if (error) {
      toast(error.message, "error");
      return;
    }
    setSuspendedByAuthor((m) => new Map(m).set(r.authorId!, true));
    toast("Account suspended", "success");
  }

  async function unsuspend(r: ReportRow) {
    if (!r.authorId || busy) return;
    setBusy(r.id);
    const { error } = await supabase.rpc("admin_unsuspend_user", { p_user_id: r.authorId });
    setBusy(null);
    if (error) {
      toast(error.message, "error");
      return;
    }
    setSuspendedByAuthor((m) => new Map(m).set(r.authorId!, false));
    toast("Suspension lifted", "success");
  }

  const open = rows.filter((r) => (statusById.get(r.id) ?? r.status) === "open");
  const closed = rows.filter((r) => (statusById.get(r.id) ?? r.status) !== "open");

  if (rows.length === 0) {
    return <EmptyState icon={ShieldCheck} title="Queue is clear" text="No reports yet. Good sign." />;
  }

  const Row = ({ r }: { r: ReportRow }) => {
    const status = statusById.get(r.id) ?? r.status;
    const href = targetHref(r);
    const isOpen = status === "open";
    const isRemoved = removedById.get(r.id) ?? false;
    const authorSuspended = r.authorId ? (suspendedByAuthor.get(r.authorId) ?? false) : false;
    // Something already removed keeps its Restore, whatever became of the rest.
    const canRemove = REMOVABLE.has(r.targetType) && (isRemoved || !r.gone);

    return (
      <div className="flex flex-col gap-2 rounded-2xl bg-surface px-3.5 py-3">
        <div className="flex items-center gap-2">
          <span className="rounded-pill bg-elevated px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-muted">
            {REPORT_LABELS[r.targetType as ReportTarget] ?? r.targetType}
          </span>
          <span className="min-w-0 flex-1 truncate text-xs text-muted">
            by @{r.reporter} · {timeAgo(r.at)}
          </span>
          <span
            className={`shrink-0 rounded-pill px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest ${
              isOpen ? "bg-danger/15 text-danger" : "bg-elevated text-faint"
            }`}
          >
            {status}
          </span>
        </div>

        <p className="text-sm font-semibold">{r.reason ?? "No reason given"}</p>
        {r.details && <p className="text-xs leading-snug text-muted">{r.details}</p>}
        {r.targetType === "sticker_pack" && (r.packName || r.packCode) && (
          <p className="text-xs text-muted">Pack: {r.packName ?? "unnamed"}{r.packCode ? ` · ${r.packCode}` : ""}</p>
        )}

        {r.evidence && <ReportEvidence evidence={r.evidence} by={r.authorUsername ?? null} />}
        {!r.evidence && (r.targetType === "message" || r.targetType === "spotlight_page") && (
          <p className="text-xs text-muted">
            {evidenceFailed ? "Couldn't load what was reported. Reload to try again." : "What was reported is no longer kept."}
          </p>
        )}

        {(isRemoved || authorSuspended) && (
          <div className="flex flex-wrap gap-1.5">
            {isRemoved && (
              <span className="rounded-pill bg-danger/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-danger">
                Content removed
              </span>
            )}
            {authorSuspended && (
              <span className="rounded-pill bg-danger/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-danger">
                Author suspended
              </span>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {href && (
            <Link
              href={href}
              className="rounded-pill border border-border px-3 py-1.5 text-xs font-semibold text-muted transition-colors hover:text-foreground"
            >
              View target
            </Link>
          )}
          {r.authorUsername && (
            <Link
              href={`/u/${r.authorUsername}`}
              className="rounded-pill border border-border px-3 py-1.5 text-xs font-semibold text-muted transition-colors hover:text-foreground"
            >
              @{r.authorUsername}
            </Link>
          )}

          <div className="flex-1" />

          {canRemove &&
            (isRemoved ? NO_RESTORE.has(r.targetType) ? null : (
              <button
                type="button"
                disabled={busy === r.id}
                onClick={() => void restoreContent(r)}
                className="flex items-center gap-1 rounded-pill border border-border px-3 py-1.5 text-xs font-semibold text-muted transition-colors hover:text-foreground disabled:opacity-50"
              >
                <Undo2 size={13} /> Restore
              </button>
            ) : (
              <button
                type="button"
                disabled={busy === r.id}
                onClick={() => void removeContent(r)}
                className="flex items-center gap-1 rounded-pill bg-danger/15 px-3 py-1.5 text-xs font-bold text-danger transition-transform active:scale-95 disabled:opacity-50"
              >
                <Trash2 size={13} /> Remove
              </button>
            ))}

          {r.authorId &&
            (authorSuspended ? (
              <button
                type="button"
                disabled={busy === r.id}
                onClick={() => void unsuspend(r)}
                className="flex items-center gap-1 rounded-pill border border-border px-3 py-1.5 text-xs font-semibold text-muted transition-colors hover:text-foreground disabled:opacity-50"
              >
                <Undo2 size={13} /> Unsuspend
              </button>
            ) : (
              <button
                type="button"
                disabled={busy === r.id}
                onClick={() => void suspend(r)}
                className="flex items-center gap-1 rounded-pill bg-danger/15 px-3 py-1.5 text-xs font-bold text-danger transition-transform active:scale-95 disabled:opacity-50"
              >
                <Ban size={13} /> Suspend
              </button>
            ))}

          {isOpen && !ackedById.get(r.id) && (
            <button
              type="button"
              disabled={busy === r.id}
              onClick={() => void acknowledge(r)}
              className="flex items-center gap-1 rounded-pill border border-border px-3 py-1.5 text-xs font-semibold text-muted transition-colors hover:text-foreground disabled:opacity-50"
            >
              <Clock size={13} /> Acknowledge
            </button>
          )}

          {isOpen && (
            <>
              <button
                type="button"
                disabled={busy === r.id}
                onClick={() => void setStatus(r, "dismissed")}
                className="flex items-center gap-1 rounded-pill border border-border px-3 py-1.5 text-xs font-semibold text-muted transition-colors hover:text-foreground disabled:opacity-50"
              >
                <XCircle size={13} /> Dismiss
              </button>
              <button
                type="button"
                disabled={busy === r.id}
                onClick={() => void setStatus(r, "resolved")}
                className="flex items-center gap-1 rounded-pill bg-accent px-3 py-1.5 text-xs font-bold text-accent-ink transition-transform active:scale-95 disabled:opacity-50"
              >
                <Check size={13} /> Resolve
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4 px-4 pt-2 pb-10">
      <SlaBanner sla={sla} />
      {open.length > 0 && (
        <section className="flex flex-col gap-2">
          <p className="px-1 text-xs font-bold uppercase tracking-widest text-faint">Open · {open.length}</p>
          {open.map((r) => <Row key={r.id} r={r} />)}
        </section>
      )}
      {closed.length > 0 && (
        <section className="flex flex-col gap-2">
          <p className="px-1 text-xs font-bold uppercase tracking-widest text-faint">Handled</p>
          {closed.map((r) => <Row key={r.id} r={r} />)}
        </section>
      )}
    </div>
  );
}
