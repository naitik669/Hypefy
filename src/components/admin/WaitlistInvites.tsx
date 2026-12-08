"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { waitlistMessage } from "@/lib/invite-link";

export type WaitlistRow = {
  id: string;
  email: string;
  created_at: string;
  invited_at: string | null;
  joined: boolean;
};

type Status = "waiting" | "invited" | "joined";

function statusOf(r: WaitlistRow): Status {
  return r.joined ? "joined" : r.invited_at ? "invited" : "waiting";
}

/**
 * Copy text that is only known once a request answers. Safari drops a
 * clipboard write that happens after an await, because the tap no longer
 * counts; a ClipboardItem built from a promise is written inside the tap and
 * filled in when the promise settles.
 */
async function copyWhenReady(text: Promise<string>): Promise<void> {
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    const blob = text.then((t) => new Blob([t], { type: "text/plain" }));
    await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
    return;
  }
  await navigator.clipboard.writeText(await text);
}

export function WaitlistInvites({ rows: initial }: { rows: WaitlistRow[] }) {
  const [rows, setRows] = useState(initial);
  const [copied, setCopied] = useState<string | null>(null);
  const [shown, setShown] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<string | null>(null);

  if (rows.length === 0) {
    return <p className="px-1 text-sm text-muted">Nobody is on the waitlist.</p>;
  }

  async function invite(row: WaitlistRow) {
    setFailed(null);
    const message = (async () => {
      const { data, error } = await createClient().rpc(
        "admin_invite_waitlister" as never,
        { p_waitlist_id: row.id } as never,
      );
      if (error || typeof data !== "string") throw new Error("invite failed");
      return waitlistMessage(data);
    })();

    try {
      await copyWhenReady(message);
    } catch {
      // The clipboard refused, but the invite may still exist: show the
      // words so they can be selected by hand.
    }
    try {
      const text = await message;
      setShown((s) => ({ ...s, [row.id]: text }));
      setRows((rs) =>
        rs.map((r) => (r.id === row.id && !r.invited_at ? { ...r, invited_at: new Date().toISOString() } : r)),
      );
      setCopied(row.id);
      setTimeout(() => setCopied((c) => (c === row.id ? null : c)), 1500);
    } catch {
      setFailed(row.id);
    }
  }

  const waiting = rows.filter((r) => statusOf(r) === "waiting").length;

  return (
    <div className="flex flex-col gap-3">
      <p className="px-1 text-xs text-muted">
        {rows.length} {rows.length === 1 ? "person" : "people"}, {waiting} not invited yet. Copy an
        invite and send it from your own email. Each invite lets one person in.
      </p>
      <div className="rounded-2xl border border-border bg-surface px-4 py-1">
        {rows.map((r) => {
          const status = statusOf(r);
          return (
            <div key={r.id} className="border-t border-border py-3 first:border-t-0">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{r.email}</p>
                  <p className="text-xs text-muted">
                    Asked {new Date(r.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                  </p>
                </div>
                {status === "joined" ? (
                  <span className="rounded-lg border border-accent px-2 py-0.5 text-xs font-bold text-accent">
                    Joined
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void invite(r)}
                    className="flex h-9 items-center gap-1.5 rounded-xl border border-border px-3 text-xs font-semibold active:scale-[0.99]"
                  >
                    {copied === r.id ? <Check size={14} className="text-accent" /> : <Copy size={14} />}
                    {copied === r.id ? "Copied" : status === "invited" ? "Copy again" : "Copy invite"}
                  </button>
                )}
              </div>
              {shown[r.id] && (
                <p className="mt-2 select-all break-all rounded-xl bg-elevated px-3 py-2 text-xs text-foreground/85">
                  {shown[r.id]}
                </p>
              )}
              {failed === r.id && (
                <p role="alert" className="mt-2 text-xs text-danger">
                  That didn&rsquo;t work. Try again.
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
