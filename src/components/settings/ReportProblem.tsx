"use client";

import { useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { MessageSquarePlus } from "lucide-react";
import { FeedbackSheet } from "@/components/settings/FeedbackSheet";
import { LOADED_BUILD } from "@/lib/app-version";
import { isNative } from "@/lib/native";

export const SUPPORT_EMAIL = "support@hypefy.chat";
const noop = () => () => {};

/**
 * The email a problem report opens: a subject, room to write, and the three
 * facts support always has to ask for (which build, app or web, what
 * device), already filled in below a line.
 */
export function problemMailto(build: string, native: boolean, userAgent: string): string {
  const body = [
    "What happened:",
    "",
    "",
    "What you expected:",
    "",
    "",
    "----",
    "Please leave this in. It tells us which version you have.",
    `Build: ${build}`,
    `Where: ${native ? "Android app" : "Web"}`,
    `Device: ${userAgent}`,
  ].join("\n");
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Problem with Hypefy")}&body=${encodeURIComponent(body)}`;
}

/**
 * "Send feedback", the Help page's way to tell us something.
 *
 * It used to open an email. Since 1 Dec 2026 it opens the feedback form,
 * which lands in a private inbox admins read at /admin/feedback, with the
 * build, the platform and the page filled in automatically. The email,
 * built by problemMailto above, stays as the fallback when the form can't
 * send, and the Help page still lists the support address underneath.
 * Reporting a person or a post is a different thing with its own menu.
 */
export function ReportProblem() {
  const native = useSyncExternalStore(noop, isNative, () => false);
  const userAgent = useSyncExternalStore(noop, () => navigator.userAgent, () => "");
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-3 rounded-2xl border border-border bg-surface px-3 py-4 text-left transition-colors hover:bg-elevated"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-elevated text-foreground">
          <MessageSquarePlus size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Send feedback</p>
          <p className="truncate text-xs text-muted">An idea, or something that isn&apos;t working</p>
        </div>
      </button>
      <FeedbackSheet
        open={open}
        onClose={() => setOpen(false)}
        build={LOADED_BUILD}
        platform={native ? "android" : "web"}
        userAgent={userAgent}
        fromPath={pathname ?? ""}
        emailHref={problemMailto(LOADED_BUILD, native, userAgent)}
      />
    </>
  );
}
