import { isUsernameAllowed } from "@hypefy/core/username";

/**
 * What sign-up has been told and no account holds yet: the username claimed
 * on the first screen, and the birthday, which a Google sign-up has nowhere
 * to put until the browser hands the account back.
 *
 * In memory only. The web keeps these in the browser's storage because every
 * step there can load a new page; the app stays running while the browser or
 * the mail app is open. If Android closes it in between, setup asks for the
 * username again and /age-check for the birthday, as they always did.
 */
let name = "";
let dob = "";

export function keepClaimedName(username: string) {
  name = isUsernameAllowed(username) ? username : "";
}
export function readClaimedName(): string {
  return name;
}
export function dropClaimedName() {
  name = "";
}

export function keepBirthday(date: string) {
  dob = date;
}
/** Once: the next account to come back from Google is somebody else's. */
export function takeBirthday(): string {
  const kept = dob;
  dob = "";
  return kept;
}
