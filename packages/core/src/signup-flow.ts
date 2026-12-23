import { normaliseLink } from "./profile-link";
import { isUsernameAllowed } from "./username";

/**
 * The sign-up flow, as both clients walk it (picked 23 Dec 2026):
 * claim a username, make the account, verify the email, make the profile,
 * say more about yourself, find people. The rules here are the ones that
 * would otherwise be written twice.
 */

export const SIGNUP_STEPS = ["claim", "account", "verify", "profile", "about", "people"] as const;
export type SignupStep = (typeof SIGNUP_STEPS)[number];

/** Where a step sits on the bar, counted from 1. */
export function stepNumber(step: SignupStep): number {
  return SIGNUP_STEPS.indexOf(step) + 1;
}

/** How many of "What do you do?" a new profile may start with. Edit profile takes five. */
export const SIGNUP_MAX_TAGS = 3;
export const SIGNUP_NAME_MAX = 30;
export const SIGNUP_NAME_MIN = 2;
export const SIGNUP_BIO_MAX = 160;

/** What the username field keeps of what was typed. */
export function cleanUsername(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9_.]/g, "").slice(0, 20);
}

/**
 * Other names near the one typed, to offer under the field. Each is a name
 * somebody could really have; whether it is free is asked separately.
 */
export function usernameIdeas(typed: string): string[] {
  const base = typed.replace(/^[._]+|[._]+$/g, "");
  if (base.length < 2) return [];
  return [`${base}.x`, `hey${base}`, `its${base}`, `${base}.hq`, `${base}_`].filter(
    (name) => name !== typed && isUsernameAllowed(name),
  );
}

/**
 * The code boxes. Our emails carry eight digits. The length is a setting in
 * Supabase, so six are enough to go on, and the boxes grow for a longer code.
 */
export const CODE_LENGTH = 6;
export const CODE_BOXES = 8;
export const CODE_MAX = 10;

/** An authenticator app's code is always six digits. An emailed one is as long as the project says. */
export function cleanCode(raw: string, boxes = CODE_BOXES): string {
  return raw.replace(/\D/g, "").slice(0, boxes === 6 ? 6 : CODE_MAX);
}

export function codeBoxes(code: string, boxes = CODE_BOXES): string[] {
  return Array.from({ length: Math.max(boxes, code.length) }, (_, i) => code[i] ?? "");
}

/** Seconds before another code can be asked for. */
export const RESEND_SECONDS = 30;

/** "0:24", as the button counts down. */
export function countdown(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** What the "Make your profile" button says: what is missing, or null when it can go on. */
export function profileMissing(form: { displayName: string; usernameReady: boolean }): string | null {
  if (form.displayName.trim().length < SIGNUP_NAME_MIN) return "Add your name";
  if (!form.usernameReady) return "Pick a username";
  return null;
}

/** Under the link field when what is typed is not one. */
export const LINK_PROBLEM = "That doesn't look like a web address.";

/**
 * The link typed at sign-up: nothing, a link to store, or not an address.
 * It becomes the first button on the profile card, labelled with its site.
 */
export function signupLink(raw: string): { ok: true; link: { label: string; url: string } | null } | { ok: false } {
  if (!raw.trim()) return { ok: true, link: null };
  const url = normaliseLink(raw);
  const host = url?.split("/")[2] ?? "";
  // One word is a typo here, not a site, though a browser would try it.
  if (!url || !/^[^.]+(\.[^.]+)+$/.test(host) || url.length > 500) return { ok: false };
  return { ok: true, link: { label: host.replace(/^www\./, "").slice(0, 40), url } };
}

/** The rows of a search dropdown that match what is typed. */
export function matchOptions(options: readonly string[], typed: string): string[] {
  const q = typed.trim().toLowerCase();
  return options.filter((o) => o.toLowerCase().includes(q));
}

/**
 * Tap a row of a dropdown. Picked comes off; at one-only the new pick takes
 * the old one's place; at the limit nothing is added.
 */
export function togglePick(picked: string[], option: string, max: number): string[] {
  if (picked.includes(option)) return picked.filter((p) => p !== option);
  if (max === 1) return [option];
  return picked.length >= max ? picked : [...picked, option];
}
