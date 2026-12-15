"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Bell, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Avatar } from "@/components/ui/Avatar";
import { FollowButton } from "@/components/profile/FollowButton";
import { useToast } from "@/components/ui/ToastProvider";
import type { FollowState } from "@/lib/follow";
import {
  detailKind,
  openLabel,
  postOrShot,
  replyBody,
  replyCall,
} from "@/lib/activity-detail";
import type { NotifGroup } from "@hypefy/core/notif-group";
import { must } from "@hypefy/core/query";

type Actor = {
  display_name: string | null;
  username: string | null;
  avatar_hue: number | null;
  avatar_url: string | null;
};

/** The thing a notification is about, as the pane draws it. */
type Thing = { ownerId: string; picture: string | null; words: string | null };
/** The comment being answered: the actor's newest on the thing. */
type Said = { id: string; body: string };

/**
 * The right-hand pane of desktop Activity (his pick AY2, 15 Dec): the picked
 * notification's post or Shot, what the person said, and a reply box, so a
 * comment can be answered without leaving Activity. Like Messages, the list
 * stays on the left (globals.css pins the page there while this pane is in
 * the document).
 *
 * Portalled to <body>: the page sits inside SwipeNav, whose transform would
 * make a `fixed` child position itself against the page instead of the
 * window. Only rendered where the window is wide and the pointer fine
 * (useWideShots in the page); a phone never mounts it and its rows still
 * navigate. Web only, a platform-forced difference under the parity rule:
 * the Expo app has no desktop shape.
 */
export function ActivityDetailPane({
  group,
  href,
  followState,
}: {
  group: NotifGroup<Actor> | null;
  href: string | null;
  followState?: FollowState;
}) {
  // Only ever mounted after hydration (the page's `wide` is false on the
  // server), but guard the server anyway.
  if (typeof document === "undefined") return null;
  return createPortal(
    <section
      data-activity-split
      aria-label="Notification"
      className="fixed inset-y-0 right-0 z-10 overflow-y-auto bg-[#0f0f0f]"
      style={{ left: "calc(var(--sidenav-w) + var(--activity-list-w))" }}
    >
      {group ? (
        <Detail
          key={group.key}
          group={group}
          href={href}
          followState={followState}
        />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-[18px] bg-surface text-muted">
            <Bell size={24} />
          </span>
          <p className="text-sm font-bold">Pick a notification</p>
          <p className="max-w-[260px] text-xs text-muted">
            It opens here, with a reply box when someone commented.
          </p>
        </div>
      )}
    </section>,
    document.body
  );
}

function Detail({
  group: g,
  href,
  followState,
}: {
  group: NotifGroup<Actor>;
  href: string | null;
  followState?: FollowState;
}) {
  const supabase = createClient();
  const toast = useToast();
  const kind = detailKind(g.type, g.target);
  const on = postOrShot(g.target);
  const actor = g.actors[0] ?? null;
  const name = actor?.display_name ?? actor?.username ?? "Someone";

  const [thing, setThing] = useState<Thing | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const [loading, setLoading] = useState(on !== null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!on) return;
    let live = true;
    (async () => {
      // A refused read is said on the pane, never taken for "nothing there":
      // a missing comment hides the reply box, which would look like a bug.
      try {
        const row: Record<string, unknown> | null =
          on.kind === "shot"
            ? must(
                await supabase
                  .from("shots")
                  .select("user_id, caption, poster_url")
                  .eq("id", on.id)
                  .maybeSingle(),
                "activity pane: the Shot"
              )
            : must(
                await supabase
                  .from("posts")
                  .select("user_id, caption, body, image_url, image_urls")
                  .eq("id", on.id)
                  .maybeSingle(),
                "activity pane: the post"
              );
        let comment: Said | null = null;
        if (kind === "comment" && g.actorId) {
          const c = must(
            await supabase
              .from("comments")
              .select("id, body")
              .eq(on.kind === "shot" ? "shot_id" : "post_id", on.id)
              .eq("user_id", g.actorId)
              .is("deleted_at", null)
              .order("created_at", { ascending: false })
              .limit(1)
              .maybeSingle(),
            "activity pane: their comment"
          );
          if (c) comment = { id: c.id as string, body: c.body as string };
        }
        if (!live) return;
        if (row) {
          const r = row as Record<string, unknown>;
          const urls = r.image_urls as string[] | null | undefined;
          setThing({
            ownerId: r.user_id as string,
            picture:
              (r.poster_url as string | null) ??
              urls?.[0] ??
              (r.image_url as string | null) ??
              g.thumb?.url ??
              null,
            words:
              (r.caption as string | null) || (r.body as string | null) || null,
          });
        }
        setSaid(comment);
        setLoading(false);
      } catch {
        if (!live) return;
        setFailed(true);
        setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
    // The pane is keyed on the group, so these only change with a new pick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function reply() {
    if (!on || !said || !thing || sending) return;
    const body = replyBody(text, actor?.username ?? null);
    if (!body) return;
    setSending(true);
    const call = replyCall(on, body, thing.ownerId, said.id);
    const { error } =
      call.fn === "create_shot_comment"
        ? await supabase.rpc(call.fn, call.args)
        : await supabase.rpc(call.fn, call.args);
    setSending(false);
    if (error) {
      // Postgres names the cause (a rate limit reads differently from a dead
      // session); keep the words so nothing typed is lost.
      toast(error.message ?? "Couldn't post that.", "error");
      return;
    }
    setText("");
    setSent(true);
  }

  const picture = thing?.picture ?? g.thumb?.url ?? null;

  return (
    <div className="flex min-h-full items-start gap-8 px-10 py-10">
      {(kind === "comment" || kind === "thing") && (
        <div className="aspect-[4/5] w-[min(420px,45%)] shrink-0 overflow-hidden rounded-[20px] bg-surface">
          {picture ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              data-activity-picture
              src={picture}
              alt=""
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full items-center p-6 text-sm text-muted">
              {loading ? (
                <Loader2
                  size={18}
                  className="mx-auto animate-spin text-faint"
                />
              ) : (
                thing?.words ?? ""
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex min-w-0 max-w-[320px] flex-1 flex-col gap-3 text-sm">
        {actor && (
          <div className="flex items-center gap-3">
            <Avatar
              name={name}
              hue={actor.avatar_hue ?? 280}
              src={actor.avatar_url ?? undefined}
              size={kind === "person" ? 64 : 36}
            />
            <div className="min-w-0">
              <p className="truncate font-bold">{name}</p>
              {actor.username && (
                <p className="truncate text-xs text-faint">@{actor.username}</p>
              )}
            </div>
          </div>
        )}

        {failed && (
          <p data-activity-failed className="text-xs text-danger">
            Couldn&apos;t load this. Open it instead.
          </p>
        )}

        {kind === "comment" && said ? (
          <p
            data-activity-said
            className="whitespace-pre-wrap break-words rounded-[14px] bg-elevated px-3.5 py-3"
          >
            {said.body}
          </p>
        ) : (
          <p className="text-muted">{g.body}</p>
        )}

        {kind === "comment" && said && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void reply();
            }}
            className="flex flex-col gap-3"
          >
            <input
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setSent(false);
              }}
              placeholder={`Reply to ${name}…`}
              aria-label={`Reply to ${name}`}
              maxLength={2000}
              className="h-11 rounded-[14px] border border-border bg-transparent px-3.5 text-sm outline-none focus:border-white/30"
            />
            {sent && <p className="text-xs text-muted">Replied.</p>}
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={!text.trim() || sending}
                className="flex h-9 items-center rounded-xl bg-accent px-4 text-sm font-bold text-accent-ink disabled:opacity-50"
              >
                {sending ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  "Reply"
                )}
              </button>
              {href && href !== "#" && (
                <OpenLink href={href} label={openLabel(g.target)} />
              )}
            </div>
          </form>
        )}

        {kind === "person" && (
          <div className="flex gap-2">
            {g.actorId && followState && (
              <FollowButton
                targetUserId={g.actorId}
                initialFollowing={followState === "following"}
                initialRequested={followState === "requested"}
                followLabel="Follow back"
                variant="inline"
              />
            )}
            {href && href !== "#" && (
              <OpenLink href={href} label={openLabel(g.target)} />
            )}
          </div>
        )}

        {(kind === "thing" ||
          kind === "plain" ||
          (kind === "comment" && !said && !loading)) &&
          href &&
          href !== "#" && (
            <div className="flex gap-2">
              <OpenLink href={href} label={openLabel(g.target)} />
            </div>
          )}
      </div>
    </div>
  );
}

function OpenLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="flex h-9 items-center rounded-xl bg-elevated px-4 text-sm font-bold hover:bg-white/10"
    >
      {label}
    </Link>
  );
}
