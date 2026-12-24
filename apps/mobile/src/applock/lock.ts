import { rpcErrorText } from "@hypefy/core/rpc-error-text";

/**
 * App lock: a PIN asked for when Hypefy is opened, and again after it has
 * been in the background a while. The web's AppLockGate and AppLockSettings,
 * without React, so the tests drive them with their own clock.
 *
 * The PIN is the account's, set on the web or here, and lives behind three
 * functions (0031, 0115): this only ever learns yes or no.
 *
 * It fails OPEN on purpose, as the web's does and for its reason: this
 * keeps someone holding your unlocked phone out, and is not encryption. A
 * dropped connection must not lock people out of their own app. What must
 * not be readable is protected by RLS, not by this.
 *
 * Different from the web, whose lock is per tab and per page load: here it
 * is per account and per run of the app. Swiping the app away locks it, and
 * so does switching to an account that has not been unlocked in this run.
 */

/** How long the app may sit in the background before it locks again (web GRACE_MS). */
export const GRACE_MS = 60_000;

type Answer = { data: unknown; error: { message: string } | null };
export type LockClient = { rpc(fn: string, args: Record<string, unknown>): PromiseLike<Answer> };

export function createAppLock({ client, now }: { client: () => Promise<LockClient>; now: () => number }) {
  let user: string | null = null;
  /** Whether this account has a PIN; null while nobody has said. */
  let has: boolean | null = null;
  let unlocked: string | null = null;
  let armed = false;
  let hiddenAt: number | null = null;
  const watchers = new Set<() => void>();

  function arm(next: boolean) {
    if (armed === next) return;
    armed = next;
    for (const fn of watchers) fn();
  }

  return {
    armed: () => armed,
    subscribe(fn: () => void): () => void {
      watchers.add(fn);
      return () => {
        watchers.delete(fn);
      };
    },

    /** Who is signed in, said on every auth event. Asks once per account, and again if the asking failed. */
    async signedIn(userId: string | null): Promise<void> {
      if (userId !== user) {
        user = userId;
        has = null;
        unlocked = null;
        arm(false);
      }
      if (!userId || has !== null) return;
      const got = await (await client()).rpc("has_lock_pin", { p_scope: "app" }).then(
        (a) => a,
        () => null,
      );
      if (user !== userId || !got || got.error || has !== null) return;
      has = got.data === true;
      if (has && unlocked !== userId) arm(true);
    },

    /** Try a PIN. The words to show, or null when it was right. */
    async open(pin: string): Promise<string | null> {
      const who = user;
      const got = await (await client()).rpc("verify_lock_pin", { p_scope: "app", p_pin: pin }).then(
        (a) => a,
        () => null,
      );
      // The function limits tries before it compares, and says so in a sentence.
      if (!got || got.error) return rpcErrorText(got?.error?.message, "Couldn't check that. Try again.");
      if (got.data !== true) return "Wrong PIN";
      if (who !== user) return null;
      unlocked = who;
      arm(false);
      return null;
    },

    away() {
      hiddenAt ??= now();
    },
    back() {
      const gone = hiddenAt === null ? 0 : now() - hiddenAt;
      hiddenAt = null;
      if (has && gone > GRACE_MS) {
        unlocked = null;
        arm(true);
      }
    },

    /** The PIN was set or removed in Settings, by someone already inside. */
    changed(next: boolean) {
      has = next;
      unlocked = user;
    },
  };
}

/** A PIN is 4 to 6 digits; the pad sends itself at the sixth, and Enter sends a shorter one. */
export const PIN_MIN = 4;
export const PIN_MAX = 6;
export const BAD_PIN = "A PIN is 4 to 6 digits.";
const CHANGE_FAILED = "Couldn't change the PIN. Try again.";

export async function hasAppPin(client: LockClient): Promise<boolean> {
  const got = await client.rpc("has_lock_pin", { p_scope: "app" });
  return !got.error && got.data === true;
}

/** The message to show, or null once set. */
export async function setAppPin(client: LockClient, pin: string): Promise<string | null> {
  const got = await client.rpc("set_lock_pin", { p_scope: "app", p_pin: pin });
  return got.error ? rpcErrorText(got.error.message, CHANGE_FAILED) : null;
}

/** Turning it off needs the PIN itself, so an unlocked phone cannot quietly do it. */
export async function clearAppPin(client: LockClient, pin: string): Promise<string | null> {
  const got = await client.rpc("clear_lock_pin", { p_scope: "app", p_current_pin: pin });
  return got.error ? rpcErrorText(got.error.message, CHANGE_FAILED) : null;
}

export type Step = "idle" | "set" | "confirm" | "remove";

/** What pressing the button does with what was typed: go on, say something, or write. The web's onSubmit. */
export function pinStep(
  step: Step,
  first: string,
  typed: string,
): { step: Step; first: string; error?: string; write?: "set" | "clear" } {
  if (!/^[0-9]{4,6}$/.test(typed)) return { step, first, error: BAD_PIN };
  if (step === "set") return { step: "confirm", first: typed };
  if (step === "confirm") {
    return typed === first ? { step, first, write: "set" } : { step: "set", first: "", error: "Those didn't match. Start again." };
  }
  return { step, first, write: "clear" };
}
