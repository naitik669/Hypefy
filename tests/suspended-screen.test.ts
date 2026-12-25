import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { SUSPENDED_ERROR, SUSPENDED_WORDS, suspendedLine, suspendedNow } from "@hypefy/core/suspension";
import { entryFor, loadProfileGate, routeFor } from "../apps/mobile/src/auth/entry";
import { loadSuspension } from "../apps/mobile/src/auth/suspension";
import { LEGAL_LINKS } from "../apps/mobile/src/settings/links";

/**
 * A suspended account, on both clients (audit of 24 Dec 2026: SAFE-3 on the
 * phone, SAFE-10 on the web). The phone opened as normal and said nothing;
 * the web said "You can still read" on a screen that replaced everything.
 */

/** Source without comments or imports, so neither can stand in for code. */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import[\s\S]*?;$/gm, "");

const NOW = Date.parse("2026-12-25T12:00:00Z");
const PAST = "2026-12-20T00:00:00Z";
const FUTURE = "2099-01-01T00:00:00Z";
const s = { user: { id: "u1" } };

type Row = { profile_completed?: boolean; suspended_at?: string | null; suspended_until?: string | null };
function db(row: { data: Row | null; error: unknown }, mine: { data: unknown; error: unknown }, session: typeof s | null = s) {
  return {
    auth: { getSession: () => Promise.resolve({ data: { session } }) },
    rpc: () => Promise.resolve(mine),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve(row) }) }) }),
  };
}
const ok = (data: Row) => ({ data, error: null });
const mine = { data: { date_of_birth: "2000-01-01", suspension_reason: "Spam" }, error: null };

describe("who counts as suspended", () => {
  it("agrees with is_suspended() in 0057: no end, or an end still to come", () => {
    expect(suspendedNow(null, null, NOW)).toBe(false);
    expect(suspendedNow(PAST, null, NOW)).toBe(true);
    expect(suspendedNow(PAST, FUTURE, NOW)).toBe(true);
    expect(suspendedNow(PAST, PAST, NOW)).toBe(false);
    const sql = readFileSync("supabase/migrations/0057_account_suspension.sql", "utf8");
    expect(sql).toContain("suspended_until is null or suspended_until > now()");
    expect(sql).toContain(`raise exception '${SUSPENDED_ERROR}'`);
  });
});

describe("the phone at launch", () => {
  it("opens the suspended screen, after the age check and setup, as the web orders them", async () => {
    const gate = await loadProfileGate(db(ok({ profile_completed: true, suspended_at: PAST }), mine), "u1");
    expect(gate?.suspended).toBe(true);
    expect(routeFor(entryFor({ session: s, profile: gate }))).toBe("/suspended");
    expect(entryFor({ session: s, profile: { date_of_birth: null, profile_completed: true, suspended: true } }).kind).toBe("age-check");
  });

  it("and the feed once it is over", async () => {
    const gate = await loadProfileGate(db(ok({ profile_completed: true, suspended_at: PAST, suspended_until: PAST }), mine), "u1");
    expect(entryFor({ session: s, profile: gate }).kind).toBe("home");
  });
});

describe("what the phone's screen knows", () => {
  it("the reason and the end date", async () => {
    expect(await loadSuspension(db(ok({ suspended_at: PAST, suspended_until: FUTURE }), mine))).toEqual({ reason: "Spam", until: FUTURE });
  });

  it("still shows when only the reason could not be read", async () => {
    expect(await loadSuspension(db(ok({ suspended_at: PAST, suspended_until: null }), { data: null, error: { message: "x" } }))).toEqual({
      reason: null,
      until: null,
    });
  });

  it("lets them in when it is lifted, has run out, or they signed out", async () => {
    expect(await loadSuspension(db(ok({ suspended_at: null, suspended_until: null }), mine))).toBe("over");
    expect(await loadSuspension(db(ok({ suspended_at: PAST, suspended_until: PAST }), mine))).toBe("over");
    expect(await loadSuspension(db(ok({ suspended_at: PAST }), mine, null))).toBe("over");
  });

  it("a read that failed is not a suspension that ended", async () => {
    expect(await loadSuspension(db({ data: null, error: { message: "offline" } }, mine))).toBeNull();
    expect(await loadSuspension(db({ data: null, error: null }, mine))).toBeNull();
    const broken = { ...db(ok({}), mine), rpc: () => Promise.reject(new Error("offline")) };
    expect(await loadSuspension(broken)).toBeNull();
    // A session that could not be renewed comes back empty, with an error.
    const stale = { ...db(ok({}), mine, null), auth: { getSession: () => Promise.resolve({ data: { session: null }, error: { message: "offline" } }) } };
    expect(await loadSuspension(stale)).toBeNull();
  });
});

describe("the two screens say the same", () => {
  const WEB = code("src/components/moderation/SuspendedScreen.tsx");
  const PHONE = code("apps/mobile/app/suspended.tsx");

  it("every shared word is drawn by both, and neither has words of its own", () => {
    for (const src of [WEB, PHONE]) {
      for (const key of Object.keys(SUSPENDED_WORDS)) expect(src, key).toContain(`{W.${key}}`);
      expect(src).toContain("{suspendedLine(ends)}");
      expect(src).not.toMatch(/>\s*[A-Z][a-z]+ [a-z]/);
    }
  });

  it("nothing claims they can still read, because the screen replaces the app", () => {
    const all = [...Object.values(SUSPENDED_WORDS), suspendedLine(null), suspendedLine("1 May 2027")].join(" ");
    expect(all).not.toMatch(/still read/i);
    expect(suspendedLine("1 May 2027")).toContain("until 1 May 2027");
  });

  it("How to appeal goes where the address to write to is, on a page open to everyone", () => {
    expect(WEB).toMatch(/href="\/grievance"/);
    expect(PHONE).toContain("`${site}/grievance`");
    expect(LEGAL_LINKS.map((l) => l.path)).toContain("/grievance");
    expect(readFileSync("src/app/(legal)/grievance/page.tsx", "utf8")).toContain("mailto:grievance@hypefy.chat");
  });

  it("Account settings and Sign out stay in reach on the phone", () => {
    expect(PHONE).toMatch(/router\.push\("\/settings\/account"\)/);
    expect(PHONE).toContain("<SignOutRow />");
  });

  it("the phone asks again when it comes back into view", () => {
    expect(PHONE).toMatch(/useFocusEffect\(ask\)/);
    expect(PHONE).toMatch(/if \(s === "active"\) ask\(\);/);
    expect(PHONE).toMatch(/if \(got === "over"\) router\.replace\("\/"\)/);
  });
});

it("a hype that fails says so on the phone, in the web's words", () => {
  const WORDS = "Couldn't hype. Try again.";
  expect(code("src/components/feed/FeedCard.tsx")).toContain(`"${WORDS}"`);
  expect(code("apps/mobile/src/feed/useHype.ts")).toMatch(/catch \{\s*setState\(before\);\s*setFailed\(true\);\s*toast\("Couldn't hype\. Try again\.", "error"\);/);
});
