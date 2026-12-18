/**
 * The General card of the Settings hub: the web's rows (src/app/(app)/
 * settings/page.tsx ITEMS), in the web's order, that this app has a screen
 * for. Plain data with no imports, so a Node test can compare it with the
 * web's list.
 *
 * Two subs differ from the web's, because the web's would be untrue here:
 * Edit profile drops "banner" (the phone's editor cannot change it yet), and
 * Account keeps its own sub: the web's "Email and login" describes a page
 * that changes the email, which the phone's Account screen does not.
 */
export const SETTINGS_ROWS = [
  { path: "/settings/profile", label: "Edit profile", sub: "Photo, name, bio, tags" },
  { path: "/settings/style", label: "Your style", sub: "Name font, glow, avatar decoration, banners" },
  { path: "/settings/account", label: "Account", sub: "Sign out, delete your account" },
  { path: "/settings/security", label: "Security", sub: "Two-factor, recovery codes, devices" },
  { path: "/settings/privacy", label: "Privacy", sub: "Who can reach you" },
  { path: "/settings/notifications", label: "Notifications", sub: "What pings you" },
  { path: "/settings/topics", label: "Topics you follow", sub: "Hashtags in your feed" },
  { path: "/creator", label: "Creator tools", sub: "Your reach, and what is working" },
] as const;

/** The web's rows this app has no screen for yet, by label. */
export const NOT_YET = ["Marketplace"] as const;

/**
 * The "Your lists" card: the web's LISTS, in its order, that this app has a
 * screen for. Library's sub drops "sounds" and "playlists" — the phone's
 * Library has neither tab yet, so the web's words would be untrue here.
 */
export const LIST_ROWS = [
  { path: "/library", label: "Library", sub: "Posts and Shots you kept" },
  { path: "/hypers", label: "Hype buddies", sub: "Your closest people" },
  { path: "/activity", label: "Your interactions", sub: "What you hyped, said, watched and rehyped" },
  { path: "/settings/archive", label: "Archive", sub: "Posts and Shots you took off without deleting" },
  { path: "/requests", label: "Follow requests", sub: "Received and sent" },
  { path: "/create/scheduled", label: "Scheduled", sub: "Waiting to go out" },
] as const;

/** The web's lists this app has no screen for yet, by label. */
export const LISTS_NOT_YET: readonly string[] = [];
