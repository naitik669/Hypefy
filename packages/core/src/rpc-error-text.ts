/**
 * What to put in a toast when a database call fails.
 *
 * Several screens showed `error.message` as it came back. That is fine when
 * the message is a sentence one of our functions raised ("Incorrect PIN"),
 * and wrong when it is not: get_or_create_dm raises the codes `dm_restricted`
 * and `blocked`, and a dropped connection or a Postgres refusal arrives as
 * "TypeError: Failed to fetch" or "permission denied for function …". Those
 * reached the screen word for word.
 */

/** Text that only a machine wrote: codes, stack-ish words, SQL. */
const TECHNICAL =
  /_|fetch|network|load failed|violates|permission denied|jwt|pgrst|function|relation|column|syntax|null value|duplicate key|constraint|timeout|abort|unexpected|internal|\bnull\b|undefined|\{|\}/i;

/**
 * The message if it reads as a sentence written for a person, otherwise the
 * fallback. A sentence here starts with a capital letter and has none of the
 * marks above.
 */
export function rpcErrorText(message: string | null | undefined, fallback: string): string {
  const m = (message ?? "").trim();
  if (!m || m.length > 140) return fallback;
  if (!/^[A-Z]/.test(m)) return fallback;
  if (TECHNICAL.test(m)) return fallback;
  return m;
}

/** Starting a chat with someone: the two refusals get their own words. */
export function dmStartErrorText(message: string | null | undefined, fallback = "Couldn't open that chat."): string {
  if (message?.includes("dm_restricted")) return "They only take DMs from people they follow.";
  if (message?.includes("blocked")) return "You can't message this account.";
  return rpcErrorText(message, fallback);
}
