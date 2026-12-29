import { isAdult, needsConsent } from "@/lib/ads";

/**
 * Whether the Android app may show this person an ad, and which one to ask for.
 *
 * Decided here rather than in the app for two reasons: ads can be stopped on
 * every phone at once without a release, and the two facts it turns on (the
 * country at the edge, a date of birth) are ones a phone could get wrong.
 *
 * Stricter than the website on age. There, someone we can't place still sees
 * non-personalised ads; in the app only a confirmed adult sees any, because
 * Google Play's Families rules reach an app that shows ads to children and
 * Hypefy admits people from 13.
 */

/** Google's own always-test unit. Showing or tapping it is never counted. */
export const TEST_UNIT = "ca-app-pub-3940256099942544/2247696110";

const UNIT = /^ca-app-pub-\d{16}\/\d+$/;

/** The unit to ask for, or null while ads are off. */
export function admobUnit(env: Record<string, string | undefined> = process.env): string | null {
  if (env.ADMOB_MODE === "test") return TEST_UNIT;
  if (env.ADMOB_MODE !== "on") return null;
  const unit = env.ADMOB_ANDROID_FEED_UNIT?.trim() ?? "";
  return UNIT.test(unit) ? unit : null;
}

export function mayShowAppAds(reader: { country: string | null; dateOfBirth: string | null | undefined }, now = new Date()) {
  return !needsConsent(reader.country) && isAdult(reader.dateOfBirth, now);
}
