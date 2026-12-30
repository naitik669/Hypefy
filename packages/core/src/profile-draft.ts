import { INTERESTS, PROFILE_TAGS, PRONOUNS } from "./profile";

/**
 * "Make your profile" before it is saved. Nothing goes to the account until
 * the end of the second page, so closing the app or reloading in between
 * used to throw it all away. Kept on the device, for this account only, and
 * dropped once the profile is saved.
 */
export type ProfileDraft = {
  displayName: string;
  bio: string;
  link: string;
  tags: string[];
  interests: string[];
  pronouns: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
};

export function packDraft(userId: string, form: ProfileDraft): string {
  const { displayName, bio, link, tags, interests, pronouns, avatarUrl, bannerUrl } = form;
  return JSON.stringify({ userId, form: { displayName, bio, link, tags, interests, pronouns, avatarUrl, bannerUrl } });
}

/** What was kept, or null when it is somebody else's or not readable. */
export function readDraft(raw: string | null, userId: string): ProfileDraft | null {
  try {
    const kept = JSON.parse(raw ?? "null") as { userId?: unknown; form?: Record<string, unknown> } | null;
    if (!kept?.form || kept.userId !== userId) return null;
    const f = kept.form;
    const text = (v: unknown) => (typeof v === "string" ? v : "");
    const url = (v: unknown) => (typeof v === "string" && v.startsWith("https://") ? v : null);
    const some = (v: unknown, of: readonly string[]) => (Array.isArray(v) ? of.filter((o) => v.includes(o)) : []);
    return {
      displayName: text(f.displayName),
      bio: text(f.bio),
      link: text(f.link),
      tags: some(f.tags, PROFILE_TAGS),
      interests: some(f.interests, INTERESTS),
      pronouns: some([f.pronouns], PRONOUNS)[0] ?? null,
      avatarUrl: url(f.avatarUrl),
      bannerUrl: url(f.bannerUrl),
    };
  } catch {
    return null;
  }
}
