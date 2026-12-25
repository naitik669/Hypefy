import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { createClient as createSupabase } from "@supabase/supabase-js";
import webpush from "web-push";
import { sendFcm, fcmConfigured } from "@/lib/fcm";
import { isPushEndpointAllowed, secretMatches } from "@/lib/api-guard";
import { pushTarget, webHref } from "@hypefy/core/notif-target";

/**
 * POST /api/push — called by a Supabase pg_net trigger on notifications INSERT.
 * Secured by the x-push-secret header. Sends a web push to every subscription
 * of the notification's recipient; prunes dead (404/410) subscriptions.
 */

// Service-role client (bypasses RLS to read any user's subscriptions)
function adminClient() {
  return createSupabase(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );
}

function pushCopy(type: string, actor: string, body: string | null) {
  switch (true) {
    // Locked-chat masking: neither the actor's real name nor the message
    // content ever reaches the notification shade. Body text for real
    // messages is already generic static copy ("sent you a message") set by
    // send_message, not the actual text — but the actor name alone would
    // still reveal *who* you're talking to on a lock screen, which defeats a
    // chat someone locked specifically to hide that contact.
    case type === "locked_dm":
      return { title: "Hypefy", body: "New message" };
    // Has no actor, so the default branch below would render ": New sign-in"
    // — the empty name, the stray colon and all.
    case type === "security_alert":
      return {
        title: "🔒 Hypefy security",
        body: body ?? "New sign-in to your account",
      };
    // No actor either: Hypefy decided. The body says what, why and what next.
    case type === "content_removed":
      return { title: "Hypefy", body: body ?? "Something of yours was removed" };
    case type === "content_restored":
      return { title: "Hypefy", body: body ?? "Something of yours is back up" };
    case type.startsWith("hype_"):
      return { title: `⭐ ${actor}`, body: body ?? "hyped your post" };
    case type === "repost":
      return { title: `↻ ${actor}`, body: body ?? "rehyped your post" };
    case type.startsWith("comment_"):
      return { title: `💬 ${actor}`, body: body ?? "commented on your post" };
    case type === "follow":
      return { title: `${actor} started following you`, body: "Tap to see their profile" };
    // From the Tune sheet's daily summary: no actor, just the count.
    case type === "hype_summary":
      return { title: "⭐ Your day on Hypefy", body: body ?? "Your hypes today" };
    case type === "milestone":
      return { title: "🏆 Milestone", body: body ?? "Your post passed a milestone" };
    case type === "spotlight_page":
      return { title: actor, body: "added a page to their Spotlight" };
    case type === "show_posted":
      return { title: actor, body: "posted a Show" };
    case type === "back_after":
      return { title: actor, body: body ?? "is back with a new post" };
    case type.startsWith("mention_"):
      return { title: `${actor} mentioned you`, body: body ?? "in a post" };
    default:
      return { title: "Hypefy", body: `${actor}: ${body ?? "new activity"}` };
  }
}

/**
 * Where tapping a push lands — the SAME rule Activity's rows use.
 *
 * This was a third copy of that rule, and it had drifted in five ways, each
 * one a push that opened the wrong screen:
 *
 *  - A new message, a call and a missed call all fell through to Activity,
 *    holding the conversation id they should have opened. Tapping a DM
 *    notification did not open the DM.
 *  - "Somebody answered your question sticker" opened the Show, which is the
 *    one screen that cannot show you the answer — the exact mistake Activity
 *    already fixed for its own rows.
 *  - follow_accepted, follow_request and referral_joined went to Activity
 *    while plain follow went to the profile, though all four are about a
 *    person.
 *  - A Diary reaction, a playlist invitation and a trial reminder each had a
 *    page to go to and went to Activity instead.
 *  - A shared-Show invitation had no branch at all.
 *
 * None of it was visible from this file: it reads as a reasonable list. It
 * only shows up beside the other copy, which is the argument for there being
 * one. Activity stays the fallback for a notification with nowhere to go —
 * that part was right, and pushTarget keeps it.
 */
function pushUrl(
  n: { type: string; target_type: string | null; target_id: string | null },
  actorUsername: string | null,
) {
  return webHref(pushTarget({ ...n, actor: { username: actorUsername } }));
}

export async function POST(req: NextRequest) {
  if (!secretMatches(req.headers.get("x-push-secret"), process.env.PUSH_WEBHOOK_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ error: "push not configured" }, { status: 503 });
  }
  const contactEmail = process.env.PUSH_CONTACT_EMAIL || "mailto:support@hypefy.chat";
  webpush.setVapidDetails(
    contactEmail.startsWith("mailto:") ? contactEmail : `mailto:${contactEmail}`,
    publicKey,
    privateKey,
  );

  const n = await req.json();
  if (!n?.user_id) return NextResponse.json({ error: "bad payload" }, { status: 400 });

  const supabase = adminClient();

  // A DM notification (type new_message / dm_post_shared, target_type
  // conversation) needs one more read to know if the RECIPIENT locked this
  // thread — locked_at is per-member, so it must be checked for n.user_id
  // specifically, not the sender.
  const isDmNotif = n.target_type === "conversation" && (n.type === "new_message" || n.type === "dm_post_shared");

  const [{ data: subs }, { data: devices }, { data: actorProfile }, { data: memberRow }] =
    await Promise.all([
      supabase.from("push_subscriptions").select("endpoint, p256dh, auth").eq("user_id", n.user_id),
      // Native (FCM) devices. A user can have both — browser and phone — and
      // should be reachable on either.
      supabase.from("push_devices").select("token").eq("user_id", n.user_id),
      n.actor_id
        ? supabase.from("profiles").select("display_name, username").eq("id", n.actor_id).maybeSingle()
        : Promise.resolve({ data: null } as any),
      isDmNotif
        ? supabase.from("conversation_members").select("locked_at")
            .eq("conversation_id", n.target_id).eq("user_id", n.user_id).maybeSingle()
        : Promise.resolve({ data: null } as any),
    ]);

  // Checks both transports: bailing on web subscriptions alone would mean a
  // user with only the app installed never receives anything.
  if (!subs?.length && !devices?.length) return NextResponse.json({ sent: 0 });

  const isLocked = isDmNotif && !!memberRow?.locked_at;
  const actorName = actorProfile?.display_name ?? actorProfile?.username ?? "Someone";
  const { title, body } = pushCopy(isLocked ? "locked_dm" : String(n.type ?? ""), actorName, n.body ?? null);
  const payload = JSON.stringify({
    title,
    body,
    url: pushUrl(n, actorProfile?.username ?? null),
    tag: `hypefy-${n.type}-${n.target_id ?? n.id}`,
  });

  const url = pushUrl(n, actorProfile?.username ?? null);
  const tag = `hypefy-${n.type}-${n.target_id ?? n.id}`;

  let sent = 0;
  await Promise.all([
    // ── Web push (browsers)
    ...(subs ?? []).map(async (sub) => {
      try {
        // Rows here are written by the client and checked only for
        // user_id, so the host is not something to take on trust.
        if (!isPushEndpointAllowed(sub.endpoint)) return;
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          payload,
        );
        sent++;
      } catch (err: any) {
        // Subscription expired or revoked — remove it (expected, not an error)
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
        } else {
          Sentry.captureException(err, { tags: { route: "push" } });
        }
      }
    }),

    // ── Native push (FCM). Skipped entirely when unconfigured, so a
    //    deployment without Firebase credentials keeps delivering web push
    //    instead of failing the whole notification.
    ...(fcmConfigured()
      ? (devices ?? []).map(async (d) => {
          const result = await sendFcm(d.token, { title, body, url, tag });
          if (result === "sent") sent++;
          // The app was uninstalled or the token rotated. Prune it, or every
          // future push retries a token that can never deliver.
          else if (result === "stale") {
            await supabase.from("push_devices").delete().eq("token", d.token);
          }
        })
      : []),
  ]);

  return NextResponse.json({ sent });
}
