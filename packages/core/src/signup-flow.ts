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

/** Said under the field when something typed was left out, so a name never changes without a word. */
export const NAME_RULES = "Letters, numbers, dots and underscores. 20 at most.";

/** Whether cleaning dropped anything a person would miss. Capitals and an @ in front are not that. */
export function lostInName(raw: string): boolean {
  return raw.trim().replace(/^@/, "").toLowerCase() !== cleanUsername(raw);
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
 * Every code is six digits, emailed or from an authenticator. The emailed one is
 * as long as "Email OTP Length" in Supabase says: raise that above six and
 * nobody can type their code.
 */
export const CODE_LENGTH = 6;

/** The one run of six digits in the text, if there is just one. */
function wholeCode(text: string): string | null {
  const runs = text.split(/\D+/).filter((run) => run.length === CODE_LENGTH);
  return runs.length === 1 ? runs[0] : null;
}

/**
 * The code in what was typed or pasted. The digits may come spaced out or on
 * lines of their own, or whole in the middle of a sentence that has other
 * numbers in it.
 */
export function cleanCode(raw: string): string {
  return wholeCode(raw) ?? raw.replace(/\D/g, "").slice(0, CODE_LENGTH);
}

export const NOTHING_TO_PASTE = "There's no code to paste. Copy it first, then come back.";

/** What was on the clipboard, or null when that is not a code. */
export function pastedCode(text: string): string | null {
  const digits = text.replace(/\D/g, "");
  return wholeCode(text) ?? (digits.length === CODE_LENGTH ? digits : null);
}

export function codeBoxes(code: string): string[] {
  return Array.from({ length: CODE_LENGTH }, (_, i) => code[i] ?? "");
}

/** The name to say hello with: all of a short one, the first word of a long one. */
export function helloName(name: string): string {
  const whole = name.trim();
  const first = whole.split(/\s+/)[0];
  return whole.length > 12 && first.length > 2 ? first : whole;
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

/** The chips "More about you" opens with. "See all" shows the rest. */
export const FIRST_TAGS = ["Creator", "Artist", "Student", "Gamer", "Musician", "Photographer"] as const;
export const FIRST_INTERESTS = ["Music", "Anime", "Gaming", "Art", "Movies", "Memes"] as const;

/** The chips to draw: a few to start with, and whatever is picked, so a pick is never out of sight. "See all" adds the rest after them, so none moves. */
export function chipsToShow(options: readonly string[], first: readonly string[], picked: string[], all: boolean): string[] {
  return [...first, ...(all ? options : picked).filter((p) => !first.includes(p))];
}

/**
 * Tap a chip. Picked comes off; at one-only the new pick takes
 * the old one's place; at the limit nothing is added.
 */
export function togglePick(picked: string[], option: string, max: number): string[] {
  if (picked.includes(option)) return picked.filter((p) => p !== option);
  if (max === 1) return [option];
  return picked.length >= max ? picked : [...picked, option];
}

/** Where the inbox behind an address opens in a browser, for the big mail services. Null for the rest. */
export function inboxFor(email: string): string | null {
  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  if (domain === "gmail.com" || domain === "googlemail.com") return "https://mail.google.com/mail/";
  if (/^(outlook|hotmail|live|msn)\.[a-z.]+$/.test(domain)) return "https://outlook.live.com/mail/";
  if (/^(yahoo|ymail)\.[a-z.]+$/.test(domain)) return "https://mail.yahoo.com/";
  if (/^(icloud|me|mac)\.com$/.test(domain)) return "https://www.icloud.com/mail/";
  if (/^(proton|protonmail)\.(me|com)$/.test(domain)) return "https://mail.proton.me/";
  return null;
}

/** What someone has done by the end of sign-up, for the tiles on the last screen. Only what is true. */
export function arrivalTiles(followed: number): string[] {
  const tiles = ["Name claimed", "Profile made"];
  if (followed > 0) tiles.push(`${followed} followed`);
  return tiles;
}

/** How long the last screen's animation runs, to its last button. Both clients. */
export const ARRIVAL_MS = 6200;

/** Someone else has the name: point at the free ones below it when there are any. */
export function takenWords(username: string, ideas: readonly string[]): string {
  return ideas.length > 0 ? `Someone has @${username}. Try one of these.` : `@${username} is taken. Try another.`;
}

/** Under "Find your people": why to bother, then how far along they are. */
export function followedWords(count: number): string {
  if (count === 0) return "Follow a few so Home isn't empty.";
  return count < 3 ? `${count} followed. Three makes a good Home.` : `${count} followed. Keep going, or head Home.`;
}

/** Whose card comes next: the first after this one not followed yet, or -1 when that was the last. */
export function nextPerson(ids: string[], at: number, followed: ReadonlySet<string>): number {
  return ids.findIndex((id, i) => i > at && !followed.has(id));
}

/** With less height than this above the keyboard, the email code's postcard is drawn at POSTCARD_SMALL. */
export const POSTCARD_ROOM = 640;
export const POSTCARD_SMALL = 0.6;
