import {
  REPORT_LABELS,
  reportMessage,
  submitReport,
  type ReportTarget,
  type SafetyClient,
  type SafetyOutcome,
} from "@hypefy/core/safety";

/**
 * What the safety menu offers, decided without React so the tests run it.
 *
 * The rows and their words are the website's: the post menu's "Block
 * @name" and "Report", the profile sheet's subtitles, the Shot menu's
 * "Report Shot". Only the safety rows are ported. Follow, Hype buddies,
 * share, mute and "not interested" sit beside them on the web and are
 * separate writes, left for later rather than half-built here.
 */

export type SafetyRow = {
  key: "report" | "block" | "unblock";
  label: string;
  sub: string;
  danger: boolean;
};

export type SafetyTarget = {
  type: ReportTarget;
  /** The reported thing's id: the post, comment, Shot, or the profile's user id. */
  id: string;
  /** Whose it is. Blocking acts on this person. */
  authorId: string;
  username?: string | null;
  /** For a Spotlight page: when it went up. See core submitReport. */
  writtenAt?: string;
};

const at = (username?: string | null) => (username ? ` @${username}` : "");

/**
 * The rows for a target, or none at all when it is the viewer's own.
 *
 * Nothing for your own content, as on the web, where the owner gets an
 * owner's menu instead. Owner actions are not ported, so on the phone your
 * own post simply has no menu.
 *
 * Comments offer Report only, as the web's held-comment actions do. A DM
 * message offers Report only too: the web's message menu has Report and no
 * Block (blocking lives in the chat's info sheet). Block lives on posts,
 * Shots and profiles.
 */
export function safetyRows(
  target: SafetyTarget,
  viewerId: string | null,
  blocked = false,
): SafetyRow[] {
  if (!viewerId || !target.id || target.authorId === viewerId) return [];
  const rows: SafetyRow[] = [];
  const canBlock = target.type !== "comment" && target.type !== "message" && !!target.authorId;

  if (canBlock && target.type === "profile" && blocked) {
    rows.push({
      key: "unblock",
      label: `Unblock${at(target.username)}`,
      sub: "They can find and message you again",
      danger: false,
    });
  } else if (canBlock && target.type === "profile") {
    rows.push({
      key: "block",
      label: `Block${at(target.username)}`,
      sub: "Their posts disappear and they can't message or call you",
      danger: true,
    });
  }

  rows.push({
    key: "report",
    label: target.type === "profile" ? `Report${at(target.username)}` : `Report ${REPORT_LABELS[target.type]}`,
    sub: target.type === "profile" ? "They won't know it came from you" : "Tell us what's wrong with this",
    danger: true,
  });

  if (canBlock && target.type !== "profile") {
    rows.push({
      key: "block",
      label: `Block @${target.username || "user"}`,
      sub: "You stop seeing each other",
      danger: true,
    });
  }
  return rows;
}

/**
 * Whether a message in a chat can be reported from this phone.
 *
 * Someone else's, and still there. Your own gets the web's Unsend instead
 * (not ported), and an unsent or removed message has nothing left to judge.
 * Every KIND counts, including the ones this app can only name ("Sent a
 * photo"): a photo is the abuse a chat report most often exists for, and
 * not being able to draw it is no reason not to be able to report it.
 */
export function canReportMessage(
  message: { id: string; sender_id: string; is_unsent?: boolean | null; removed_at?: string | null },
  viewerId: string | null,
): boolean {
  if (!viewerId || !message.id) return false;
  if (message.sender_id === viewerId) return false;
  return !message.is_unsent && !message.removed_at;
}

/**
 * Sends a report for whatever the sheet was opened on.
 *
 * A DM message is NOT a row in `reports`. The web reports it through the
 * `report_message` RPC, which writes `message_reports` (what the admin
 * queue reads for chats) and checks that the reporter is in the chat.
 * Sending a message through `submitReport` would put it in the wrong
 * table, where the chat queue never sees it, while telling the reporter it
 * went. The RPC takes no details, as the web's message sheet asks for none.
 */
export function sendSafetyReport(
  supabase: SafetyClient,
  input: { target: SafetyTarget; viewerId: string; reason: string; details?: string | null },
): Promise<SafetyOutcome> {
  const { target, viewerId, reason, details } = input;
  if (target.type === "message") {
    return reportMessage(supabase, { messageId: target.id, reason });
  }
  return submitReport(supabase, {
    reporterId: viewerId,
    targetType: target.type,
    targetId: target.id,
    reason,
    details,
    writtenAt: target.writtenAt,
  });
}
