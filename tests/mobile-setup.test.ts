import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { entryFor, loadProfileGate, routeFor } from "../apps/mobile/src/auth/entry";
import {
  checkUsername,
  cleanUsername,
  saveSetup,
  statusBeforeChecking,
  type SetupClient,
  type SetupForm,
} from "../apps/mobile/src/onboarding/setup";
import { LINK_PROBLEM } from "@hypefy/core/signup-flow";
import { wordDifferences } from "./helpers/screen-words";
import { submitDob } from "../apps/mobile/src/onboarding/age";

/**
 * Profile setup and the age prompt on the phone (14 Dec 2026).
 *
 * A phone sign-up never chose a username: the launch went straight to the
 * feed and the Profile tab said to finish on the website, which is a dead
 * end for a Play reviewer. The web's (app) layout sends a missing date of
 * birth to /age-check and an incomplete profile to /setup-profile, in that
 * order; the phone now does the same. Decisions and writes are driven with
 * fakes; the screens are read only for their wiring.
 */

const complete = { date_of_birth: "2000-01-01", profile_completed: true, suspended: false };

describe("where a signed-in launch goes", () => {
  const s = { user: { id: "u1" } };

  it("no date of birth: the age prompt first, even before setup", () => {
    expect(entryFor({ session: s, profile: { date_of_birth: null, profile_completed: false, suspended: false } })).toEqual({
      kind: "age-check",
    });
    expect(entryFor({ session: s, profile: { date_of_birth: null, profile_completed: true, suspended: false } }).kind).toBe(
      "age-check",
    );
  });

  it("a date but an unfinished profile: setup", () => {
    expect(entryFor({ session: s, profile: { date_of_birth: "2000-01-01", profile_completed: false, suspended: false } })).toEqual({
      kind: "setup-profile",
    });
    expect(entryFor({ session: s, profile: { date_of_birth: "2000-01-01", profile_completed: null, suspended: false } }).kind).toBe(
      "setup-profile",
    );
  });

  it("both done: the feed", () => {
    expect(entryFor({ session: s, profile: complete })).toEqual({ kind: "home" });
  });

  it("a profile that could not be read does not send a finished account back through setup", () => {
    expect(entryFor({ session: s, profile: null })).toEqual({ kind: "home" });
  });

  it("each outcome has its route", () => {
    expect(routeFor({ kind: "age-check" })).toBe("/age-check");
    expect(routeFor({ kind: "setup-profile" })).toBe("/setup-profile");
    for (const r of ["/age-check", "/setup-profile", "/suspended"]) {
      expect(existsSync(`apps/mobile/app${r}.tsx`), `${r} has no screen`).toBe(true);
    }
  });
});

describe("reading the gate", () => {
  /** The live grants: the birthday is readable only through my_private_profile (24 Dec 2026). */
  function gateClient(row: { data: unknown; error: unknown }, mine: { data: unknown; error: unknown }) {
    const asked: { table?: string; columns?: string; eq?: [string, string]; rpc?: string } = {};
    const client = {
      rpc(name: string) {
        asked.rpc = name;
        return Promise.resolve(mine);
      },
      from(table: string) {
        asked.table = table;
        return {
          select(columns: string) {
            asked.columns = columns;
            const refused = /date_of_birth/.test(columns);
            return {
              eq(column: string, value: string) {
                asked.eq = [column, value];
                return {
                  maybeSingle: () =>
                    Promise.resolve(refused ? { data: null, error: { code: "42501", message: "permission denied" } } : row),
                };
              },
            };
          },
        };
      },
    };
    return { client, asked };
  }
  const done = { data: { profile_completed: true }, error: null };
  const born = { data: { date_of_birth: "2000-01-01" }, error: null };

  it("reads the birthday through my_private_profile, because the table refuses it", async () => {
    const { client, asked } = gateClient(done, born);
    expect(await loadProfileGate(client, "u1")).toEqual(complete);
    expect(asked).toEqual({ table: "profiles", columns: "profile_completed, suspended_at, suspended_until", eq: ["id", "u1"], rpc: "my_private_profile" });
  });

  it("a new sign-up reaches setup, and one with no birthday the age prompt", async () => {
    const s = { user: { id: "u1" } };
    const fresh = { data: { profile_completed: false }, error: null };
    const gate = await loadProfileGate(gateClient(fresh, born).client, "u1");
    expect(entryFor({ session: s, profile: gate }).kind).toBe("setup-profile");
    const ageless = await loadProfileGate(gateClient(done, { data: { date_of_birth: null }, error: null }).client, "u1");
    expect(entryFor({ session: s, profile: ageless }).kind).toBe("age-check");
  });

  it("a failed read or no row is null, never a half-filled gate", async () => {
    const x = { message: "x" };
    for (const [row, mine] of [
      [{ data: null, error: x }, born],
      [{ data: null, error: null }, born],
      // An error is a failure even if a row came with it.
      [{ data: { profile_completed: true }, error: x }, born],
      [done, { data: null, error: x }],
      [done, { data: { date_of_birth: "2000-01-01" }, error: x }],
      // Signed out as the server sees it: no answer is not "no birthday".
      [done, { data: null, error: null }],
    ]) {
      expect(await loadProfileGate(gateClient(row, mine).client, "u1")).toBeNull();
    }
  });
});

type Call = { op: string; table: string; args?: unknown; filters: [string, unknown][] };
type Reply = { data?: unknown; error: { code?: string; message?: string } | null };
function fake(answer: Reply, inserted: Reply = { error: null }) {
  const calls: Call[] = [];
  const filter = (call: Call) => {
    const f = {
      eq(column: string, value: unknown) {
        call.filters.push([column, value]);
        return f;
      },
      maybeSingle: () => Promise.resolve(answer),
      then<A = typeof answer, B = never>(
        ok?: ((r: typeof answer) => A | PromiseLike<A>) | null,
        bad?: ((e: unknown) => B | PromiseLike<B>) | null,
      ) {
        return Promise.resolve(answer).then(ok, bad);
      },
    };
    return f;
  };
  const client: SetupClient = {
    from(table: string) {
      return {
        select(columns: string) {
          const call: Call = { op: "select", table, args: columns, filters: [] };
          calls.push(call);
          return filter(call);
        },
        update(row: Record<string, unknown>) {
          const call: Call = { op: "update", table, args: row, filters: [] };
          calls.push(call);
          return filter(call);
        },
        insert(row: Record<string, unknown>) {
          calls.push({ op: "insert", table, args: row, filters: [] });
          return Promise.resolve(inserted);
        },
      };
    },
  };
  return { client, calls };
}

const form: SetupForm = {
  displayName: "  Ana Lee ",
  username: "Ana.Lee",
  avatarHue: 150,
  avatarUrl: null,
  bannerUrl: "https://x.test/b.jpg",
  bio: "  ",
  link: "",
  tags: ["Designer"],
  interests: ["Music", "Not a real one"],
  pronouns: "she/her",
};

describe("the username", () => {
  it("is cleaned as typed: lower case, allowed characters only", () => {
    expect(cleanUsername("Ana Lee!_.9")).toBe("analee_.9");
  });

  it("is checked only once it has the right shape", () => {
    expect(statusBeforeChecking("")).toBe("idle");
    expect(statusBeforeChecking("ab")).toBe("invalid");
    expect(statusBeforeChecking("abc")).toBe("checking");
  });

  it("someone else's is taken; your own is still yours", async () => {
    expect(await checkUsername(fake({ data: { id: "other" }, error: null }).client, "ana", "me")).toBe("taken");
    expect(await checkUsername(fake({ data: { id: "me" }, error: null }).client, "ana", "me")).toBe("available");
    const { client, calls } = fake({ data: null, error: null });
    expect(await checkUsername(client, "ana", "me")).toBe("available");
    expect(calls[0]).toMatchObject({ table: "profiles", args: "id", filters: [["username", "ana"]] });
  });

  it("a failed check is not 'available', and a malformed one asks nothing", async () => {
    expect(await checkUsername(fake({ data: null, error: { message: "offline" } }).client, "ana", "me")).toBe(
      "checking",
    );
    const { client, calls } = fake({ data: null, error: null });
    expect(await checkUsername(client, "a!", "me")).toBe("invalid");
    expect(calls).toHaveLength(0);
  });
});

describe("saving", () => {
  it("writes the web's update to the account's own row, marking it completed", async () => {
    const { client, calls } = fake({ error: null });
    expect(await saveSetup(client, "me", form)).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({
      op: "update",
      table: "profiles",
      args: {
        username: "ana.lee",
        display_name: "Ana Lee",
        bio: null,
        profile_tags: ["Designer"],
        pronouns: "she/her",
        interests: ["Music"],
        avatar_hue: 150,
        avatar_url: null,
        banner_url: "https://x.test/b.jpg",
        profile_completed: true,
      },
      filters: [["id", "me"]],
    });
  });

  it("a taken username comes back as the web's words", async () => {
    const out = await saveSetup(fake({ error: { code: "23505", message: "dup" } }).client, "me", form);
    expect(out).toEqual({ ok: false, error: "That username is taken. Try another." });
  });

  it("any other refusal is said, not swallowed", async () => {
    const out = await saveSetup(fake({ error: { message: "permission denied" } }).client, "me", form);
    expect(out).toEqual({ ok: false, error: "permission denied" });
  });

  it("a link becomes the first button on the profile card, once the profile is in", async () => {
    const { client, calls } = fake({ error: null });
    expect(await saveSetup(client, "me", { ...form, link: "www.ana.studio/work" })).toEqual({ ok: true });
    expect(calls.map((c) => c.op)).toEqual(["update", "insert"]);
    expect(calls[1]).toMatchObject({
      table: "profile_links",
      args: { user_id: "me", label: "ana.studio", url: "https://www.ana.studio/work", position: 0 },
    });
  });

  it("no link is written when the profile was refused, and a refused link is said", async () => {
    const refused = fake({ error: { message: "no" } });
    await saveSetup(refused.client, "me", { ...form, link: "ana.studio" });
    expect(refused.calls.map((c) => c.op)).toEqual(["update"]);

    const half = fake({ error: null }, { error: { message: "no" } });
    const out = await saveSetup(half.client, "me", { ...form, link: "ana.studio" });
    expect(out).toEqual({ ok: false, error: expect.stringContaining("the link isn't") });
  });

  it("something that is not an address stops the save before anything is written", async () => {
    const { client, calls } = fake({ error: null });
    expect(await saveSetup(client, "me", { ...form, link: "hello" })).toEqual({ ok: false, error: LINK_PROBLEM });
    expect(calls).toHaveLength(0);
  });

  it("refuses before writing without a valid username, a name, or a user", async () => {
    const { client, calls } = fake({ error: null });
    expect((await saveSetup(client, "me", { ...form, username: "a" })).ok).toBe(false);
    expect((await saveSetup(client, "me", { ...form, displayName: "  " })).ok).toBe(false);
    expect((await saveSetup(client, "", form)).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe("the date of birth", () => {
  function rpcFake(error: { message?: string } | null) {
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    return {
      calls,
      client: {
        rpc(fn: string, args: Record<string, unknown>) {
          calls.push({ fn, args });
          return Promise.resolve({ error });
        },
      },
    };
  }

  it("goes through set_date_of_birth", async () => {
    const { client, calls } = rpcFake(null);
    expect(await submitDob(client, "2000-05-06")).toEqual({ ok: true });
    expect(calls).toEqual([{ fn: "set_date_of_birth", args: { p_dob: "2000-05-06" } }]);
  });

  it("under 13, or no date, asks nothing", async () => {
    const { client, calls } = rpcFake(null);
    const young = new Date();
    young.setFullYear(young.getFullYear() - 10);
    expect((await submitDob(client, young.toISOString().slice(0, 10))).ok).toBe(false);
    expect((await submitDob(client, "")).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("the database's refusal is passed on", async () => {
    expect(await submitDob(rpcFake({ message: "already set" }).client, "2000-05-06")).toEqual({
      ok: false,
      error: "already set",
    });
  });
});

/** Comments and imports gone — both have stood in for code in this repo. */
function body(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

describe("one set of rules with the web", () => {
  const action = readFileSync("src/app/setup-profile/actions.ts", "utf8");

  it("the two pages say the same things", () => {
    const diff = wordDifferences(
      ["src/components/onboarding/SetupStepper.tsx", "src/components/onboarding/ProfileCard.tsx"],
      ["apps/mobile/app/setup-profile.tsx", "apps/mobile/src/onboarding/ProfileCard.tsx"],
    );
    expect(diff.shared).toBeGreaterThan(20);
    // The web crops in the page and checks the file itself; here the system's
    // picker crops, and only hands over photos.
    expect(diff.web).toEqual(["Frame your banner", "Frame your photo", "Image must be under 10MB.", "Please choose an image file."]);
    // The web's server reads the profile before drawing; here that can fail on screen.
    expect(diff.phone).toEqual(["Couldn't check who is signed in.", "Couldn't load your profile.", "That didn't load", "Try again"]);
  });

  it("the same columns are written as the web writes", () => {
    const keys = (src: string) => [...src.slice(src.indexOf(".update({"), src.indexOf("})", src.indexOf(".update({"))).matchAll(/^\s+(\w+)[:,]/gm)].map((m) => m[1]);
    const web = keys(action);
    expect(web.length).toBeGreaterThan(8);
    expect(keys(readFileSync("apps/mobile/src/onboarding/setup.ts", "utf8"))).toEqual(web);
  });

  it("find your people says the same things", () => {
    expect(wordDifferences(["src/components/onboarding/FollowSuggestions.tsx"], ["apps/mobile/app/find-people.tsx"])).toEqual({
      web: [],
      phone: [],
      shared: expect.any(Number),
    });
  });

  it("the same username rule and the same refusals", () => {
    expect(action).toContain("/^[a-z0-9_.]{3,20}$/");
    expect(action).toContain('"That username is taken. Try another."');
    expect(action).toContain('"Pick a valid username (3–20 chars, a–z 0–9 . _)."');
    expect(action).toContain("profile_completed: true");
  });
});

describe("the screens are wired", () => {
  it("launch reads the profile only for a session that is otherwise in", () => {
    const src = body("apps/mobile/app/index.tsx");
    expect(src).toMatch(
      /const first = entryFor\(\{ session, error, passed \}\);\s*if \(first\.kind !== "home" \|\| !session\) return first;\s*const profile = await loadProfileGate\(supabase as never, session\.user\.id\);\s*return entryFor\(\{ session, error, profile, passed \}\);/,
    );
  });

  it("setup saves through saveSetup and leaves only when it is saved", () => {
    const src = body("apps/mobile/app/setup-profile.tsx");
    const finish = src.slice(src.indexOf("async function finish()"), src.indexOf("if (loadError)"));
    expect(finish).toMatch(/const result = await saveSetup\(supabase as never, userId, \{ \.\.\.form, username: name\.username \}\);/);
    const refused = finish.slice(finish.indexOf("if (!result.ok) {"), finish.indexOf("router.replace"));
    expect(refused).toMatch(/setError\(result\.error\);/);
    expect(refused).toMatch(/return;/);
    expect(finish.trimEnd()).toMatch(/dropClaimedName\(\);\s*await dropProfileDraft\(\);\s*router\.replace\("\/find-people"\);\s*\}$/);
  });

  it("what is typed is kept on the phone until then, and never before it was read", () => {
    const src = body("apps/mobile/app/setup-profile.tsx");
    expect(src).toMatch(/if \(userId\) void keepProfileDraft\(packDraft\(userId, form\)\);\s*\}, \[userId, form\]\);/);
    expect(src).toMatch(/const kept = readDraft\(await readProfileDraft\(\), user\.id\);[\s\S]*setUserId\(user\.id\);[\s\S]*\.\.\.kept,/);
  });

  it("the first page is held by the shared rule, and a bad link", () => {
    const src = body("apps/mobile/app/setup-profile.tsx");
    expect(src).toMatch(/const missing = profileMissing\(\{ displayName: form\.displayName, usernameReady: name\.ready \}\);/);
    const next = src.slice(src.indexOf("function next()"), src.indexOf("async function finish()"));
    expect(next).toMatch(/if \(missing \|\| uploading\) return;\s*if \(!signupLink\(form\.link\)\.ok\) return setLinkBad\(true\);\s*setError\(null\);\s*setStep\("about"\);/);
  });

  it("a refused profile read is said, never drawn as an empty form that would save blanks", () => {
    const src = body("apps/mobile/app/setup-profile.tsx");
    expect(src).toMatch(
      /const \{ data: p, error: readError \} = await supabase\s*\.from\("profiles"\)[\s\S]*?if \(readError\) \{\s*setLoadError\([^;]*\);\s*return;\s*\}[\s\S]*?setUserId\(user\.id\);/,
    );
  });

  it("the age prompt saves through submitDob and goes back through the entry router", () => {
    const src = body("apps/mobile/app/age-check.tsx");
    expect(src).toMatch(
      /const result = await submitDob\(supabase as never, dob\);[\s\S]*?if \(!result\.ok\) \{\s*setError\(result\.error\);\s*return;\s*\}\s*router\.replace\("\/"\);/,
    );
  });
});
