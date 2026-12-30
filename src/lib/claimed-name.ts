import { isUsernameAllowed } from "@hypefy/core/username";

/**
 * The username picked on the first sign-up screen, kept until the profile is
 * made. In between come an email, a code and perhaps a trip to Google, any of
 * which can load a new page. Nothing is reserved: the name is theirs once the
 * profile is saved, and it is checked again then.
 *
 * It also goes along in the new account's own metadata, for someone who
 * finishes on another device. A day, so it is not offered to whoever uses
 * this browser next week.
 */
const KEY = "hypefy_claimed_name";
const TTL_MS = 24 * 60 * 60 * 1000;

export function keepClaimedName(name: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ name, at: Date.now() }));
  } catch {
    /* private mode: the profile page asks for the name again */
  }
}

export function readClaimedName(): string {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as { name?: unknown; at?: number } | null;
    if (typeof kept?.name !== "string" || Date.now() - (kept.at ?? 0) > TTL_MS) return "";
    return isUsernameAllowed(kept.name) ? kept.name : "";
  } catch {
    return "";
  }
}

export function dropClaimedName() {
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(FORM_KEY);
  } catch {
    /* nothing to do */
  }
  password = "";
}

/**
 * The email and birthday typed at sign-up, for coming back to fix the address.
 * This tab only, and never the password: that one is kept in memory below.
 */
const FORM_KEY = "hypefy_signup_form";

/** Never written to storage: any full page load forgets it, as does confirming the email. */
let password = "";
export function keepSignupPassword(typed: string) {
  password = typed;
}
export function readSignupPassword(): string {
  return password;
}

export function keepSignupForm(form: { email: string; dob: string }) {
  try {
    sessionStorage.setItem(FORM_KEY, JSON.stringify(form));
  } catch {
    /* private mode: they type it again */
  }
}

export function readSignupForm(): { email: string; dob: string } | null {
  try {
    const form = JSON.parse(sessionStorage.getItem(FORM_KEY) ?? "null") as { email?: unknown; dob?: unknown } | null;
    return typeof form?.email === "string" && typeof form.dob === "string" ? { email: form.email, dob: form.dob } : null;
  } catch {
    return null;
  }
}

/** "Make your profile" while it is not saved yet: see @hypefy/core/profile-draft. */
const DRAFT_KEY = "hypefy_profile_draft";
export function keepProfileDraft(draft: string) {
  try {
    localStorage.setItem(DRAFT_KEY, draft);
  } catch {
    /* private mode: they type it again */
  }
}
export function readProfileDraft(): string | null {
  try {
    return localStorage.getItem(DRAFT_KEY);
  } catch {
    return null;
  }
}
export function dropProfileDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* nothing to do */
  }
}
