import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import {
  HELP_ACTIONS,
  HELP_CONTENT,
  HELP_FOOTER,
  HELP_GESTURES,
  HELP_INTRO,
  HELP_REPORT_NOTE,
} from "../apps/mobile/src/help/content";
import { LEGAL_LINKS } from "../apps/mobile/src/settings/links";
import { isOpenPath } from "@/lib/invite-gate";

/**
 * The phone's Help screen (18 Dec 2026): the web's /help glossary, word for
 * word, with the app's support contact and the legal pages. The words are
 * data and compared with the web's source; the screen is read as text with
 * comments stripped.
 */

function code(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}
/** JSX text as a reader sees it: entities decoded, whitespace runs as one space. */
const flat = (s: string) => s.replace(/&apos;/g, "'").replace(/\s+/g, " ");

const WEB = code("src/app/(app)/help/page.tsx");
const WEB_FLAT = flat(WEB);
const SCREEN = code("apps/mobile/app/help.tsx");
const SETTINGS = code("apps/mobile/app/settings/index.tsx");
const WEB_SETTINGS = flat(code("src/app/(app)/settings/page.tsx"));

/** The web's entries, in its order, from the source. */
function webEntries(list: "CONTENT" | "ACTIONS") {
  const start = WEB.indexOf(`const ${list}: Entry[] = [`);
  const end = WEB.indexOf("];", start);
  const block = WEB.slice(start, end);
  return [...block.matchAll(/term: "([^"]+)",\s*what: "([^"]+)",(?:\s*href: "([^"]+)",\s*hrefLabel: "([^"]+)",)?/g)].map((m) => ({
    term: m[1],
    what: m[2],
    href: m[3],
    label: m[4],
  }));
}

describe("the glossary is the web's", () => {
  for (const [name, phone] of [["CONTENT", HELP_CONTENT], ["ACTIONS", HELP_ACTIONS]] as const) {
    it(`${name}: every term, in order, word for word`, () => {
      const web = webEntries(name);
      expect(web.length).toBeGreaterThan(3);
      expect(phone.map((e) => e.term)).toEqual(web.map((e) => e.term));
      phone.forEach((e, i) => expect(e.what, e.term).toBe(web[i].what));
    });

    it(`${name}: the web's links, where the phone has the screen; none it does not`, () => {
      const web = webEntries(name);
      phone.forEach((e, i) => {
        if (e.link) {
          expect(e.link.label).toBe(web[i].label);
          expect(e.link.path).toBe(web[i].href);
          // A route is a file, or a folder's index (app/shows/index.tsx since 21 Dec 2026).
          const route = e.link.path === "/shots" ? "apps/mobile/app/(tabs)/shots.tsx" : `apps/mobile/app${e.link.path}.tsx`;
          const index = `apps/mobile/app${e.link.path}/index.tsx`;
          expect(existsSync(route) || existsSync(index), route).toBe(true);
        } else if (web[i].href) {
          // Left off on purpose: the phone has no screen for these yet.
          expect(["/messages/spotlight"]).toContain(web[i].href);
        }
      });
    });
  }

  it("the intro, the gesture and the report note", () => {
    expect(WEB_FLAT).toContain(HELP_INTRO);
    for (const g of HELP_GESTURES) expect(WEB_FLAT).toContain(`${g.lead}</strong> ${g.rest.trim()}`);
    expect(WEB_FLAT).toContain(HELP_REPORT_NOTE);
  });
});

describe("the legal pages", () => {
  it("the web's footer, each open on the invite wall the phone's browser can never pass", () => {
    for (const l of HELP_FOOTER) {
      expect(isOpenPath(l.path), l.path).toBe(true);
      expect(WEB).toContain(`href="${l.path}"`);
      expect(WEB_FLAT).toContain(l.label);
    }
    // And the other direction: every page the web's Help footer links is here.
    const webFooter = [...WEB.matchAll(/<Link href="(\/[a-z-]+)" className="underline/g)].map((m) => m[1]);
    expect(webFooter.length).toBeGreaterThan(3);
    expect(HELP_FOOTER.map((l) => l.path)).toEqual(webFooter);
    expect(SCREEN).toMatch(/HELP_FOOTER\.map\(\(l\) => \([\s\S]*?Linking\.openURL\(`\$\{site\}\$\{l\.path\}`\)/);
  });
  it("Settings' footer now has Grievance too, the website's whole list", () => {
    expect(LEGAL_LINKS.map((l) => l.path)).toContain("/grievance");
    expect(LEGAL_LINKS.length).toBe([...WEB_SETTINGS.matchAll(/<Link href="\/(terms|privacy|guidelines|cookies|child-safety|grievance)"/g)].length);
  });
});

describe("Still stuck", () => {
  it("Report a problem opens the web's email, marked as the Android app", () => {
    expect(SCREEN).toMatch(/Linking\.openURL\(problemMailto\(buildName\(\), true, deviceName\(\)\)\)/);
    expect(SCREEN).toMatch(/import \{ SUPPORT_EMAIL, problemMailto \} from "@hypefy\/core\/report-problem";/);
  });
  it("Email support writes to the support inbox", () => {
    expect(SCREEN).toMatch(/Linking\.openURL\(`mailto:\$\{SUPPORT_EMAIL\}`\)/);
    expect(SCREEN).toContain('label="Report a problem"');
    expect(SCREEN).toContain('sub="Something broken or not working right"');
    expect(SCREEN).toContain('label="Email support"');
  });
  it("the build names this app's version and the update it runs", () => {
    const fn = SCREEN.slice(SCREEN.indexOf("function buildName()"), SCREEN.indexOf("function deviceName()"));
    expect(fn).toMatch(/Constants\.expoConfig\?\.version/);
    expect(fn).toMatch(/Updates\.updateId/);
  });
});

describe("Settings opens it", () => {
  it("a Support card with the web's Help row", () => {
    expect(SETTINGS).toMatch(/<SettingsCard title="Support">\s*<SettingsRow\s*first\s*label="Help"\s*sub="What Hype, Shot and Show mean, and where to report a problem"\s*icon=\{HelpCircle\}\s*onPress=\{\(\) => router\.push\("\/help"\)\}/);
    expect(WEB_SETTINGS).toContain('sub="What Hype, Shot and Show mean, and where to report a problem"');
  });
});

describe("the two hand-drawn marks are the web's", () => {
  it("Ghost Share and Spotlight, path for path", () => {
    const glyphs = readFileSync("apps/mobile/src/glyphs.tsx", "utf8");
    const ghost = readFileSync("src/components/ui/GhostShareIcon.tsx", "utf8");
    const spot = readFileSync("src/components/diary/SpotlightIcon.tsx", "utf8");
    for (const d of ["M2 13.2 L5.6 9.6", "M7.2 8 L10 5.2", "M9 2.8 H13.2 V7", "M13.2 2.8 L11.4 4.6"]) {
      expect(ghost).toContain(`d="${d}"`);
      expect(glyphs).toContain(`d="${d}"`);
    }
    const spark = "M15 7.1 Q15.4 10.6 18.9 11 Q15.4 11.4 15 14.9 Q14.6 11.4 11.1 11 Q14.6 10.6 15 7.1 Z";
    expect(spot).toContain(spark);
    expect(glyphs).toContain(spark);
  });
});
