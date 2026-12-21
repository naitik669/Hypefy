/**
 * The Help screen's words: the web's glossary (src/app/(app)/help/page.tsx
 * CONTENT and ACTIONS), word for word, so the phone explains Hypefy's terms
 * the way the site does. tests/mobile-help.test.ts holds every sentence to
 * the web's source.
 *
 * The links go to this app's own screens. One of the web's is left off,
 * because the phone has no screen for it yet and a link that goes nowhere
 * is worse than none: Spotlight's "Open Spotlight". The words stay.
 *
 * Plain data with no imports, so a Node test can read it as a value.
 */
export type HelpIcon = "post" | "shot" | "show" | "spotlight" | "hype" | "buddy" | "ghost" | "library" | "private";

export type HelpEntry = {
  icon: HelpIcon;
  term: string;
  what: string;
  link?: { label: string; path: string };
};

export const HELP_INTRO = "Hypefy uses a few words of its own. Here is what they all mean.";

export const HELP_CONTENT: readonly HelpEntry[] = [
  {
    icon: "post",
    term: "Post",
    what: "A photo and your thoughts. Posts stay up until you delete them, and they're what fills the Home feed.",
  },
  {
    icon: "shot",
    term: "Shot",
    what: "A short video reel. Shots get their own tab, and they play full-screen one after another.",
    link: { label: "Open Shots", path: "/shots" },
  },
  {
    icon: "show",
    term: "Show",
    what: "A moment that disappears after 24 hours — unless you keep it, in which case it stays on your profile.",
    link: { label: "Your Shows", path: "/shows" },
  },
  {
    icon: "spotlight",
    term: "Spotlight",
    what: "Where your circle's pages are: a page is a short note — a line, an emoji, a song — that people you follow back can read for 24 hours. React, hype it with a star, or reply. Tap the open book in Messages.",
  },
];

export const HELP_ACTIONS: readonly HelpEntry[] = [
  {
    icon: "hype",
    term: "Hype",
    what: "The applause. Hyping a post or a Shot tells the person you liked it, and pushes more like it into your feed.",
  },
  {
    icon: "buddy",
    term: "Hype buddy",
    what: "One of your closest people. Their posts come first in the Hype buddies feed. Your list is private — nobody is told they're on it.",
    link: { label: "Your Hype buddies", path: "/hypers" },
  },
  {
    icon: "ghost",
    term: "Ghost Share",
    what: "Puts a post or a Shot near the top of one person's feed without telling them it was you. It works with people you follow who follow you back, and you get a few each week. You'll see that it was placed, and nothing after that. People you follow back can do the same for you: if a ghost floats up when you hype something, someone placed it for you. Find it under Share.",
  },
  {
    icon: "library",
    term: "Library",
    what: "Everything you keep: posts, Shots and sounds. Tap the bookmark to add something. Group things into playlists, and invite people to a playlist so they can add to it too.",
    link: { label: "Your Library", path: "/library" },
  },
  {
    icon: "private",
    term: "Private account",
    what: "With a private account, people have to ask before they can follow you and see your posts. Requests wait until you answer them.",
    link: { label: "Follow requests", path: "/requests" },
  },
];

/**
 * The web's "Hidden gestures", only the ones this app has: holding a
 * comment. Holding a photo to zoom, holding an avatar for the profile card,
 * and swiping a sheet down are not on the phone yet, and telling someone
 * to do a thing that does nothing is worse than not telling them.
 */
export const HELP_GESTURES: readonly { lead: string; rest: string }[] = [
  { lead: "Hold a comment", rest: " for reply, copy and delete." },
];

export const HELP_REPORT_NOTE =
  "To report a post, a Shot or a person, use the ··· menu on the thing itself — reports reach us faster that way, and the other person is never told it came from you.";

/**
 * The web's footer, opened in the phone's browser. Every one is a page the
 * invite wall leaves open (tests/mobile-help.test.ts), since the phone's
 * browser can never pass it.
 */
export const HELP_FOOTER = [
  { label: "Terms of Service", path: "/terms" },
  { label: "Privacy Policy", path: "/privacy" },
  { label: "Community Guidelines", path: "/guidelines" },
  { label: "Child Safety", path: "/child-safety" },
  { label: "Grievance Redressal", path: "/grievance" },
] as const;
