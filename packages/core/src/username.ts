/**
 * What a username may be: one rule for the website, the phone, and
 * migration 0240 (which refuses the same names in the database).
 */

/** The characters and the length, the same as profiles_username_check. */
export const USERNAME_SHAPE = /^[a-z0-9_.]{3,20}$/;

/**
 * Only digits. Refused because a phone number is going to be a way to sign
 * in: "9876543210" as somebody's username could be mistaken for somebody
 * else's number. None existed when this was added (37 accounts, 23 Dec 2026).
 */
export function isOnlyDigits(username: string): boolean {
  return /^[0-9]+$/.test(username);
}

/** May someone choose this username? */
export function isUsernameAllowed(username: string): boolean {
  return USERNAME_SHAPE.test(username) && !isOnlyDigits(username);
}

/** Under the field and on a refused save, when the name is only digits. */
export const USERNAME_ONLY_DIGITS = "A username can't be only numbers.";
