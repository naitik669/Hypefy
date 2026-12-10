/**
 * Choosing who a forward goes to, then sending it.
 *
 * Forwarding used to send the moment a name was tapped. Each row carried
 * its own Send pill, so the first tap was already the send — there was no
 * way to look at the list, change your mind, or pick three people and send
 * once. Now a tap only picks; nothing leaves until Send is pressed, and
 * Send is only there once somebody is picked.
 *
 * Pure, and it takes the actual sending as an argument, so the order and
 * the stopping rule below are tested by running them rather than by
 * reading the sheet.
 */

/** Pick or unpick one recipient. Never changes the set it was given. */
export function toggleRecipient(picked: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(picked);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** Whether the Send button is shown at all. */
export function canSendForward(picked: ReadonlySet<string>, busy: boolean): boolean {
  return picked.size > 0 && !busy;
}

export type DeliverResult = { ok: true } | { ok: false; error: string };

export type ForwardOutcome = {
  /** Everyone it reached, in the order they were sent to. */
  sent: string[];
  /** Who it stopped at and why, or null when everyone got it. */
  failed: { id: string; error: string } | null;
};

/**
 * Send to each recipient in turn, stopping at the first that fails.
 *
 * One at a time: each recipient gets a run of messages, and those runs
 * should not interleave on the server. Stopping rather than carrying on
 * means the person is told exactly who it stopped at, and the caller can
 * drop everyone in `sent` from the selection, so pressing Send again goes
 * only to the ones still waiting — never a second copy to someone who
 * already has it.
 */
export async function forwardToEach(
  recipients: readonly string[],
  deliver: (id: string) => Promise<DeliverResult>,
): Promise<ForwardOutcome> {
  const sent: string[] = [];
  for (const id of recipients) {
    const r = await deliver(id);
    if (!r.ok) return { sent, failed: { id, error: r.error } };
    sent.push(id);
  }
  return { sent, failed: null };
}
