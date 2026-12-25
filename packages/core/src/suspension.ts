/**
 * What a suspended person is told, and when they count as suspended.
 *
 * Shared because both clients replace the app with one screen, and two copies
 * of "is it over yet" would let one of them lock out a person the database
 * already lets write. The triggers in migration 0057 are the enforcement; this
 * is the explanation.
 */

/** The database's refusal (0057 tg_block_suspended), word for word. */
export const SUSPENDED_ERROR = "Your account is suspended.";

/** The same rule as is_suspended() in 0057: an end date in the past is over. */
export function suspendedNow(at: string | null | undefined, until: string | null | undefined, now = Date.now()): boolean {
  return !!at && (!until || new Date(until).getTime() > now);
}

export const SUSPENDED_WORDS = {
  title: "Your account is suspended",
  reason: "Reason",
  // Not "you can still read": this screen stands in for the whole app.
  kept: "Your account and everything in it are kept. If you think this is a mistake, you can appeal and a person will look at it.",
  appeal: "How to appeal",
  guidelines: "Community Guidelines",
  account: "Account settings",
} as const;

/** The line under the title. `ends` is the end date as each client writes dates. */
export function suspendedLine(ends: string | null): string {
  return ends
    ? `You can't use Hypefy until ${ends}.`
    : "You can't use Hypefy while this is in place.";
}
