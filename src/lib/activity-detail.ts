import type { NotifTarget } from "@hypefy/core/notif-target";

/**
 * What desktop Activity's right-hand pane shows for a picked notification
 * (his pick AY2, 15 Dec: "two panes, like Messages — pick a notification,
 * see the post and reply on the right").
 *
 *  - "comment": somebody commented on, replied on or mentioned you on a post
 *    or Shot. The pane shows the thing, their latest comment on it, and a
 *    reply box. The notification itself never carries the comment's words
 *    ("commented on your post"), so the pane looks the comment up.
 *  - "person": a follow, an accepted request, a referral. Their face and
 *    Follow back.
 *  - "thing": a hype, a rehype, a share of a post or Shot or Show. The
 *    picture and Open.
 *  - "plain": everything else (a sign-in alert, a trial reminder). The words
 *    and, where there is one, Open.
 *
 * Web only: the Expo app has no desktop shape.
 */
export type DetailKind = "comment" | "person" | "thing" | "plain";

const PERSON = new Set(["follow", "follow_accepted", "follow_request", "referral_joined"]);

/** The post or Shot a notification is about, if it is about one. */
export function postOrShot(t: NotifTarget): { kind: "post" | "shot"; id: string } | null {
  if (t.kind === "post") return { kind: "post", id: t.id };
  if (t.kind === "post-comment") return { kind: "post", id: t.postId };
  if (t.kind === "shot") return { kind: "shot", id: t.id };
  return null;
}

export function detailKind(type: string, target: NotifTarget): DetailKind {
  if (PERSON.has(type)) return "person";
  const on = postOrShot(target);
  if (on && (type.startsWith("comment_") || type.startsWith("mention_"))) return "comment";
  if (on || target.kind === "show") return "thing";
  return "plain";
}

/** What the Open button says. */
export function openLabel(target: NotifTarget): string {
  switch (target.kind) {
    case "post":
    case "post-comment":
      return "Open post";
    case "shot":
      return "Open Shot";
    case "show":
    case "show-answers":
      return "Open Show";
    case "profile":
      return "Open profile";
    case "conversation":
      return "Open chat";
    case "appeal":
      return "How to appeal";
    default:
      return "Open";
  }
}

/**
 * The call that posts a reply: the same RPCs the comments sheet uses, with
 * the comment being answered as the parent, so the reply lands in its thread
 * and its author is told.
 */
export function replyCall(
  on: { kind: "post" | "shot"; id: string },
  body: string,
  ownerId: string,
  parentId: string,
):
  | { fn: "create_shot_comment"; args: { p_shot_id: string; p_body: string; p_owner_id: string; p_parent_id: string } }
  | { fn: "create_comment"; args: { p_post_id: string; p_body: string; p_owner_id: string; p_parent_id: string } } {
  return on.kind === "shot"
    ? { fn: "create_shot_comment", args: { p_shot_id: on.id, p_body: body, p_owner_id: ownerId, p_parent_id: parentId } }
    : { fn: "create_comment", args: { p_post_id: on.id, p_body: body, p_owner_id: ownerId, p_parent_id: parentId } };
}

/** A reply starts by naming who it answers, as it does in the comments sheet. */
export function replyBody(text: string, username: string | null): string {
  const t = text.trim();
  if (!t || !username) return t;
  return t.startsWith(`@${username}`) ? t : `@${username} ${t}`;
}
