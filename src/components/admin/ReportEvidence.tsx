"use client";

import Link from "next/link";
import { ChatImg, ChatLink, ChatVideo } from "@/components/messages/ChatMedia";
import { VoiceMessage } from "@/components/messages/VoiceMessage";
import { evidenceView, type Evidence } from "@/lib/report-evidence";

/**
 * What was reported, on its row in the queue: the one message, or the one
 * page, as it stood then. Never the chat around it.
 *
 * Photos wait for a tap. Some of what is reported is not something anybody
 * should be shown by scrolling past it.
 */
export function ReportEvidence({ evidence, by }: { evidence: Evidence; by: string | null }) {
  const v = evidenceView(evidence);
  const media = v.photos.length + v.videos.length;
  const count = [v.photos.length && `${v.photos.length} photo${v.photos.length === 1 ? "" : "s"}`, v.videos.length && `${v.videos.length} video${v.videos.length === 1 ? "" : "s"}`]
    .filter(Boolean)
    .join(" and ");

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-background px-3 py-2.5">
      <p className="text-xs text-muted">
        {by ? `@${by}` : "Someone"} ·{" "}
        <time dateTime={evidence.said_at} suppressHydrationWarning>
          {new Date(evidence.said_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
        </time>
      </p>
      {v.text && <p className="whitespace-pre-wrap break-words text-sm">{v.text}</p>}
      {v.label && <p className="text-sm text-muted">{v.label}</p>}
      {v.shared && (
        <Link href={v.shared} className="w-fit text-xs font-semibold underline">
          Open it
        </Link>
      )}
      {v.voice && <VoiceMessage url={v.voice.url} storedDuration={v.voice.duration} peaks={v.voice.peaks} mine={false} />}
      {v.file && (
        <ChatLink url={v.file.url} target="_blank" rel="noopener noreferrer" className="w-fit break-all text-sm font-semibold underline">
          {v.file.name}
        </ChatLink>
      )}
      {media > 0 && (
        <details>
          <summary className="cursor-pointer text-xs font-semibold">Show {count}</summary>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {v.photos.map((url) => (
              <ChatImg key={url} url={url} alt="Reported photo" className="max-h-80 min-h-24 w-full rounded-lg object-contain" />
            ))}
            {v.videos.map((url) => (
              <ChatVideo key={url} url={url} controls playsInline className="max-h-80 min-h-24 w-full rounded-lg" />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
