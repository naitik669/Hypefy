/**
 * What a send is told to you once the sheet has closed.
 *
 * Shared by both clients, because the words and the one thing you would do
 * next are the whole of the feedback now: the sheet reports nothing itself,
 * so a difference between the two here is a difference in whether a person
 * can tell that a share missed.
 */

/** One recipient, and the conversation the share reached, or nothing. */
export type ShareLanding = { name: string; conversationId: string | null };

/** What the toast says, and what its one button offers. */
export type ShareReport = {
  text: string;
  kind: "success" | "error";
  /** The button: the chat it went to, the inbox, or sending the misses again. */
  offer: "chat" | "chats" | "retry";
  label: string;
  /** Under the message: who did get it. */
  detail?: string;
  /** "See chat" only: where it landed. */
  conversationId?: string;
  /** "Try again" only: the names that missed, in the order they were picked. */
  missed: string[];
};

/** "Leo", "Leo and Nia", "Leo, Nia and Ada". */
export function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * The report for one send, or null when there was nothing to send.
 *
 * A send that missed anyone is an error even if most of it went: the names
 * that missed are the news, and whoever did get it goes underneath rather
 * than into the same sentence, where "Sent to 2 of 3" used to leave you
 * working out which two.
 */
export function shareReport(landings: ShareLanding[]): ShareReport | null {
  if (landings.length === 0) return null;
  const reached = landings.filter((l) => l.conversationId);
  const missed = landings.filter((l) => !l.conversationId);

  if (missed.length === 0) {
    const alone = reached.length === 1;
    return {
      text: alone ? `Sent to ${reached[0].name}` : `Sent to ${reached.length} people`,
      kind: "success",
      offer: alone ? "chat" : "chats",
      label: alone ? "See chat" : "See chats",
      conversationId: alone ? (reached[0].conversationId as string) : undefined,
      missed: [],
    };
  }

  return {
    text: `Didn't reach ${listNames(missed.map((l) => l.name))}`,
    kind: "error",
    offer: "retry",
    label: "Try again",
    detail: reached.length ? `${listNames(reached.map((l) => l.name))} got it` : undefined,
    missed: missed.map((l) => l.name),
  };
}
