"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { BottomSheet } from "@/components/ui/BottomSheet";
import {
  FEEDBACK_KINDS,
  FEEDBACK_LABELS,
  MAX_FEEDBACK_LENGTH,
  submitFeedback,
  type FeedbackKind,
} from "@hypefy/core/feedback";

/**
 * The suggestion inbox's form: Idea or Something's broken, and some words.
 *
 * Web only for now, by Naitik's decision on 1 Dec 2026 ("web first"). That
 * is a deliberate exception to the parity rule: the Expo app gets this form
 * later, calling the same submitFeedback from @hypefy/core.
 *
 * What it sends goes to a private, admin-only inbox. No reply is promised,
 * so the thank-you says only that we read it.
 */
export function FeedbackSheet({
  open,
  onClose,
  build,
  platform,
  userAgent,
  fromPath,
  emailHref,
}: {
  open: boolean;
  onClose: () => void;
  build: string;
  platform: "web" | "android";
  userAgent: string;
  fromPath: string;
  /** The old email route, kept as the fallback when the form can't send. */
  emailHref: string;
}) {
  const supabase = createClient();
  const [kind, setKind] = useState<FeedbackKind | null>(null);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  function close() {
    onClose();
    setKind(null);
    setBody("");
    setSending(false);
    setError(null);
    setDone(false);
  }

  async function send() {
    if (sending) return;
    setSending(true);
    setError(null);
    const out = await submitFeedback(supabase as never, { kind, body, build, platform, userAgent, fromPath });
    setSending(false);
    if (!out.ok) {
      setError(out.error);
      return;
    }
    setDone(true);
  }

  return (
    <BottomSheet open={open} onClose={close} title="Send feedback">
      {done ? (
        <div className="flex flex-col items-center gap-2 py-8">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-accent/15 text-accent">
            <Check size={26} />
          </span>
          <p className="text-sm font-semibold">Thanks, we read every one</p>
          <button type="button" onClick={close} className="mt-2 text-xs font-semibold text-muted underline">
            Close
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 pb-3">
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="What kind of feedback">
            {FEEDBACK_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => setKind(k)}
                className={`rounded-xl border px-3 py-3 text-sm font-semibold transition-colors ${
                  kind === k ? "border-accent bg-accent/10 text-foreground" : "border-border text-muted hover:bg-white/5"
                }`}
              >
                {FEEDBACK_LABELS[k]}
              </button>
            ))}
          </div>

          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={MAX_FEEDBACK_LENGTH}
            placeholder={kind === "bug" ? "What happened, and what did you expect?" : "What would make Hypefy better?"}
            rows={5}
            aria-label="Your feedback"
            className="w-full resize-none rounded-xl border border-border bg-surface px-3 py-2.5 text-sm outline-none placeholder:text-faint focus:border-white/25"
          />
          <p className="-mt-2 text-right text-[11px] text-faint">
            {body.length}/{MAX_FEEDBACK_LENGTH}
          </p>

          {error && (
            <p role="alert" className="text-xs text-red-400">
              {error}{" "}
              <a href={emailHref} className="underline">
                Email us instead
              </a>
            </p>
          )}

          <button
            type="button"
            onClick={send}
            disabled={!kind || !body.trim() || sending}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent text-sm font-bold text-accent-ink transition-transform active:scale-[0.99] disabled:opacity-50"
          >
            {sending ? <><Loader2 size={16} className="animate-spin" /> Sending…</> : "Send"}
          </button>
          <p className="text-center text-[11px] text-faint">
            Only the Hypefy team sees this. To report a person or a post, use the ··· menu on it.
          </p>
        </div>
      )}
    </BottomSheet>
  );
}
