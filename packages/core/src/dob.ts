/**
 * Dates of birth, as the one string shape both clients store.
 *
 * `YYYY-MM-DD`, which is what `signUp` puts in `date_of_birth` and what
 * `ageFromDob` reads. Both clients ask for it with three wheels in a sheet,
 * so what the wheels offer, and the composing, are here once.
 *
 * The rule worth sharing is the month length. 31 February and 29 February
 * in a common year are the inputs that a naive form accepts and the
 * database then rejects, or worse, silently rolls forward into March.
 */

import { MIN_AGE } from "./signup-check";

/** How many days that month has, leap years included. */
export function daysInMonth(year: number, monthIndex: number): number {
  // Day 0 of the next month is the last day of this one, and Date does the
  // leap-year arithmetic — including the 400-year rule, which hand-written
  // checks usually miss.
  return new Date(year, monthIndex + 1, 0).getDate();
}

/** `2000-01-05`, with both parts padded, from its three numbers. */
export function composeDob(year: number, monthIndex: number, day: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(monthIndex + 1)}-${pad(day)}`;
}

/**
 * The three numbers back out of a stored date, or null when it is not one.
 *
 * `monthIndex` is 0-11, matching `Date` and `daysInMonth`, because the
 * alternative — 1-12 here and 0-11 everywhere else — is the off-by-one that
 * shows up as a birthday a month out.
 */
export function parseDob(
  value: string,
): { year: number; monthIndex: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (monthIndex < 0 || monthIndex > 11) return null;
  if (day < 1 || day > daysInMonth(year, monthIndex)) return null;
  return { year, monthIndex, day };
}

/** The earliest year either client offers. */
export const MIN_DOB_YEAR = 1900;

export const DOB_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

/** What the picker opens on when no date has been given. */
export function dobStart(value: string, today: Date) {
  return parseDob(value) ?? { year: today.getFullYear() - 20, monthIndex: 0, day: 1 };
}

/** "August 14, 2004", or "" when there is no date yet. */
export function dobInWords(value: string): string {
  const at = parseDob(value);
  return at ? `${DOB_MONTHS[at.monthIndex]} ${at.day}, ${at.year}` : "";
}

/** "You turn 23 on March 14.", so a wrong year is seen before it is stored: it can't be changed later. */
function turning(born: { year: number; monthIndex: number; day: number }, today: Date): string {
  const thisYear = today.getFullYear();
  const isToday = born.monthIndex === today.getMonth() && born.day === today.getDate();
  if (isToday) return `You turn ${thisYear - born.year} today.`;
  const passed = born.monthIndex < today.getMonth() || (born.monthIndex === today.getMonth() && born.day < today.getDate());
  return `You turn ${thisYear - born.year + (passed ? 1 : 0)} on ${DOB_MONTHS[born.monthIndex]} ${born.day}.`;
}

function ageOn(born: { year: number; monthIndex: number; day: number }, today: Date): number {
  const before = today.getMonth() < born.monthIndex || (today.getMonth() === born.monthIndex && today.getDate() < born.day);
  return today.getFullYear() - born.year - (before ? 1 : 0);
}

type DobRow = { value: number; label: string };

/**
 * The three wheels for where they have been turned to: the rows each offers,
 * and the date they make together. Rows that cannot be (31 February, next
 * month) are left out, so there is no dead row to land on.
 *
 * The date is worked out rather than written back over the pick: turn 31 to
 * February and back to March and the 31 is still there to come back to.
 *
 * Until a wheel has been turned (`touched`) there is no date to use: the
 * wheels have to open on some day, and one stray tap used to store it for good.
 * Under 13 is refused here too, not after the sheet has closed on it.
 */
export function dobWheels(pick: { year: number; monthIndex: number; day: number }, today: Date, touched = true) {
  const thisYear = today.getFullYear();
  const years: DobRow[] = [];
  for (let y = thisYear; y >= MIN_DOB_YEAR; y--) years.push({ value: y, label: String(y) });

  const lastMonth = pick.year === thisYear ? today.getMonth() : 11;
  const months: DobRow[] = DOB_MONTHS.slice(0, lastMonth + 1).map((m, i) => ({ value: i, label: m.slice(0, 3) }));
  const monthIndex = Math.min(pick.monthIndex, lastMonth);

  const lastDay =
    pick.year === thisYear && monthIndex === today.getMonth() ? today.getDate() : daysInMonth(pick.year, monthIndex);
  const days: DobRow[] = Array.from({ length: lastDay }, (_, i) => ({ value: i + 1, label: String(i + 1) }));
  const day = Math.min(pick.day, lastDay);

  const born = { year: pick.year, monthIndex, day };
  const tooYoung = touched && ageOn(born, today) < MIN_AGE;
  return {
    years,
    months,
    days,
    year: pick.year,
    monthIndex,
    day,
    dob: composeDob(pick.year, monthIndex, day),
    use: touched ? `Use ${DOB_MONTHS[monthIndex]} ${day}, ${pick.year}` : "Pick your birthday",
    turning: touched ? turning(born, today) : "Turn the wheels to your birthday.",
    tooYoung,
    ready: touched && !tooYoung,
  };
}
