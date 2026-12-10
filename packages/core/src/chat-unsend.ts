/**
 * Unsending, asked about first.
 *
 * Unsend used to happen at once and offer Undo in a toast for five
 * seconds. That put the decision after the fact, and with several
 * messages selected it meant one toast per message, each with its own
 * Undo, stacked over the thread. Now it asks once, before anything
 * happens — Unsend or Cancel — for one message or for a selection.
 *
 * Pure, with the server call passed in, so who gets unsent and what
 * happens on a failure are tested by running them.
 */

type Unsendable = { id: string; sender_id: string; is_unsent?: boolean | null };

/**
 * Which of these can be unsent by `me`: only your own, and only once.
 * The server refuses anybody else's, so they are never sent to it.
 */
export function unsendable<T extends Unsendable>(msgs: readonly T[], me: string | null | undefined): T[] {
  if (!me) return [];
  return msgs.filter((m) => m.sender_id === me && !m.is_unsent);
}

/**
 * What the confirmation says. `skipped` is how many picked messages are
 * someone else's: they stay, and the dialog says so rather than letting
 * "Unsend 2 messages" quietly mean two of five.
 */
export function unsendPrompt(count: number, skipped = 0): { title: string; body: string; confirm: string } {
  // No question mark: the dialog puts its own full stop after every title.
  const title = count === 1 ? "Unsend message" : `Unsend ${count} messages`;
  let body = count === 1
    ? "It will be removed for everyone in this chat."
    : "They will be removed for everyone in this chat.";
  if (skipped > 0) {
    body += skipped === 1
      ? " 1 message that isn't yours stays."
      : ` ${skipped} messages that aren't yours stay.`;
  }
  return { title, body, confirm: "Unsend" };
}

export type UnsendOutcome = { done: string[]; failed: string[] };

/**
 * Unsend each, one after another. A failure does not stop the rest: every
 * message was confirmed, so each is tried, and the caller is told which
 * went and which did not.
 */
export async function unsendEach(
  ids: readonly string[],
  call: (id: string) => PromiseLike<{ error: unknown }>,
): Promise<UnsendOutcome> {
  const done: string[] = [];
  const failed: string[] = [];
  for (const id of ids) {
    let ok = false;
    try {
      ok = !(await call(id)).error;
    } catch {
      ok = false;
    }
    (ok ? done : failed).push(id);
  }
  return { done, failed };
}
