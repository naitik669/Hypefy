"use client";

import { useState } from "react";
import Link from "next/link";
import { Inbox } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/ui/ToastProvider";
import {
  FEEDBACK_LABELS,
  FEEDBACK_STATUS_LABELS,
  type FeedbackKind,
  type FeedbackStatus,
} from "@hypefy/core/feedback";

export type FeedbackRow = {
  id: string;
  kind: string;
  body: string;
  build: string | null;
  platform: string | null;
  fromPath: string | null;
  status: string;
  note: string | null;
  handledAt: string | null;
  handledBy: string | null;
  at: string;
  username: string | null;
  displayName: string | null;
};

/** The filters across the top. "Open" is everything not yet done or declined. */
const FILTERS = ["open", "idea", "bug", "closed", "all"] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_LABELS: Record<Filter, string> = {
  open: "To read",
  idea: "Ideas",
  bug: "Bugs",
  closed: "Done",
  all: "All",
};

function matches(filter: Filter, kind: string, status: string): boolean {
  const closed = status === "done" || status === "wont_do";
  switch (filter) {
    case "open": return !closed;
    case "idea": return kind === "idea";
    case "bug": return kind === "bug";
    case "closed": return closed;
    case "all": return true;
  }
}

function when(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/**
 * The private suggestion inbox (spec signed off 1 Dec 2026).
 *
 * Written for whoever on the team reads it, not for an engineer: each card
 * is the person's words first, then who and when, with the build and page
 * in small print. One tap marks it Read, Done or Won't do; an optional note
 * stays private to the team. There is no reply, vote or merge: the inbox is
 * private by decision, and nothing here reaches the person who wrote it.
 *
 * Every change goes through admin_triage_feedback(), which refuses anyone
 * who is not an admin. This component hiding nothing is deliberate: the
 * database is the control.
 */
export function FeedbackInbox({ rows }: { rows: FeedbackRow[] }) {
  const supabase = createClient();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>("open");
  const [status, setStatus] = useState(() => new Map(rows.map((r) => [r.id, r.status])));
  const [notes, setNotes] = useState(() => new Map(rows.map((r) => [r.id, r.note ?? ""])));
  const [busy, setBusy] = useState<string | null>(null);

  if (rows.length === 0) {
    return <EmptyState icon={Inbox} title="No feedback yet" text="Ideas and bug reports from Help → Send feedback land here." />;
  }

  async function triage(r: FeedbackRow, next: FeedbackStatus) {
    if (busy) return;
    setBusy(r.id);
    const note = notes.get(r.id) ?? "";
    const { error } = await supabase.rpc("admin_triage_feedback", {
      p_id: r.id,
      p_status: next,
      p_note: note,
    });
    setBusy(null);
    if (error) {
      toast(error.message, "error");
      return;
    }
    setStatus((m) => new Map(m).set(r.id, next));
    toast(`Marked ${FEEDBACK_STATUS_LABELS[next].toLowerCase()}`, "success");
  }

  const shown = rows.filter((r) => matches(filter, r.kind, status.get(r.id) ?? r.status));
  const count = (f: Filter) => rows.filter((r) => matches(f, r.kind, status.get(r.id) ?? r.status)).length;

  return (
    <div className="flex flex-col gap-3 px-4 pb-24 pt-2">
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={filter === f}
            onClick={() => setFilter(f)}
            className={`shrink-0 rounded-pill px-3 py-1.5 text-xs font-semibold transition-colors ${
              filter === f ? "bg-foreground text-background" : "bg-surface text-muted hover:text-foreground"
            }`}
          >
            {FILTER_LABELS[f]} · {count(f)}
          </button>
        ))}
      </div>

      {shown.length === 0 && <p className="py-8 text-center text-sm text-muted">Nothing here.</p>}

      {shown.map((r) => {
        const s = (status.get(r.id) ?? r.status) as FeedbackStatus;
        const who = r.username ? `@${r.username}` : r.displayName ?? "a deleted account";
        return (
          <article key={r.id} className="flex flex-col gap-2 rounded-2xl bg-surface px-3.5 py-3">
            <div className="flex items-center gap-2">
              <span
                className={`rounded-pill px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest ${
                  r.kind === "bug" ? "bg-danger/15 text-danger" : "bg-accent/15 text-accent"
                }`}
              >
                {FEEDBACK_LABELS[r.kind as FeedbackKind] ?? r.kind}
              </span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted">
                {r.username ? <Link href={`/u/${r.username}`} className="hover:underline">{who}</Link> : who} · {when(r.at)}
              </span>
              <span className="shrink-0 rounded-pill bg-elevated px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-faint">
                {FEEDBACK_STATUS_LABELS[s] ?? s}
              </span>
            </div>

            <p className="whitespace-pre-wrap text-sm leading-relaxed">{r.body}</p>

            <p className="text-[11px] text-faint">
              {[r.platform === "android" ? "Android app" : r.platform === "web" ? "Web" : null, r.build && `build ${r.build}`, r.fromPath && `from ${r.fromPath}`]
                .filter(Boolean)
                .join(" · ")}
              {r.handledBy && ` · last handled by @${r.handledBy}`}
            </p>

            <textarea
              value={notes.get(r.id) ?? ""}
              onChange={(e) => setNotes((m) => new Map(m).set(r.id, e.target.value))}
              maxLength={1000}
              rows={1}
              placeholder="Private note for the team (optional)"
              aria-label="Private note"
              className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-xs outline-none placeholder:text-faint focus:border-white/25"
            />

            <div className="flex flex-wrap gap-2">
              {(["read", "done", "wont_do"] as const).map((next) => (
                <button
                  key={next}
                  type="button"
                  disabled={busy === r.id}
                  onClick={() => triage(r, next)}
                  className={`rounded-pill border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                    s === next ? "border-accent text-foreground" : "border-border text-muted hover:text-foreground"
                  }`}
                >
                  Mark {FEEDBACK_STATUS_LABELS[next].toLowerCase()}
                </button>
              ))}
            </div>
          </article>
        );
      })}
    </div>
  );
}
