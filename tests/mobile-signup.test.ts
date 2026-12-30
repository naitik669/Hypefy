import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { loadFirstPeople } from "@hypefy/core/first-people";
import { askAboutName } from "../apps/mobile/src/onboarding/name-check";
import {
  dropClaimedName,
  keepBirthday,
  keepClaimedName,
  readClaimedName,
  takeBirthday,
} from "../apps/mobile/src/auth/signing-up";
import { wordDifferences } from "./helpers/screen-words";

/**
 * The new sign-up on the phone (23 Dec 2026): what it carries between
 * screens, how it asks about a name, the code page, and who it offers to
 * follow. What can be called is called; screens are read for wiring only.
 */
const strip = (p: string) =>
  readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("what sign-up carries before there is an account", () => {
  beforeEach(() => {
    dropClaimedName();
    takeBirthday();
  });

  it("keeps a claimed name until it is used, and only a possible one", () => {
    keepClaimedName("maya");
    expect(readClaimedName()).toBe("maya");
    expect(readClaimedName()).toBe("maya");
    keepClaimedName("12345");
    expect(readClaimedName()).toBe("");
    keepClaimedName("maya");
    dropClaimedName();
    expect(readClaimedName()).toBe("");
  });

  it("hands the birthday over once, so it can't land on somebody else's account", () => {
    keepBirthday("2000-05-06");
    expect(takeBirthday()).toBe("2000-05-06");
    expect(takeBirthday()).toBe("");
  });

  it("signing in with Google clears a birthday left from a sign-up", () => {
    expect(strip("apps/mobile/src/auth/AuthCard.tsx")).toContain('keepBirthday(mode === "signup" ? dob : "");');
  });

  it("the birthday is sent once the Google account is really in", () => {
    const cb = strip("apps/mobile/app/auth/callback.tsx");
    expect(cb).toMatch(/if \(dob\) await submitDob\(supabase as never, dob\);\s*return \{ kind: "done"/);
    expect(cb.indexOf("takeBirthday();")).toBeGreaterThan(cb.indexOf("if (!data.session)"));
  });

  it("the claimed name goes with the new account, and setup reads it back", () => {
    expect(strip("apps/mobile/src/auth/AuthCard.tsx")).toMatch(/data: \{ date_of_birth: dob, age_confirmed: true, claimed_username: claim\.username \}/);
    expect(strip("apps/mobile/app/setup-profile.tsx")).toMatch(
      /row\.username \?\? \(typeof claimed === "string" && isUsernameAllowed\(claimed\) \? claimed : readClaimedName\(\)\)/,
    );
  });
});

describe("asking whether a name is free", () => {
  const db = (rows: { id: string; username: string }[] | null, error: unknown = null) => {
    const asked: string[][] = [];
    return {
      asked,
      client: { from: () => ({ select: () => ({ in: (_c: string, v: string[]) => (asked.push(v), Promise.resolve({ data: rows, error })) }) }) },
    };
  };

  it("free, taken, and your own is not taken", async () => {
    expect((await askAboutName(db([]).client, "maya", null)).status).toBe("available");
    expect((await askAboutName(db([{ id: "x", username: "maya" }]).client, "maya", null)).status).toBe("taken");
    expect((await askAboutName(db([{ id: "me", username: "maya" }]).client, "maya", "me")).status).toBe("available");
  });

  it("offers up to three names near it that nobody has", async () => {
    const { client, asked } = db([{ id: "x", username: "maya" }, { id: "y", username: "maya.x" }]);
    const { ideas } = await askAboutName(client, "maya", null);
    expect(ideas).toEqual(["heymaya", "itsmaya", "maya.hq"]);
    expect(asked[0]).toContain("maya");
  });

  it("a check nobody answered is not a free name", async () => {
    expect(await askAboutName(db(null, { message: "offline" }).client, "maya", null)).toEqual({ status: "offline", ideas: [] });
  });
});

describe("check your email", () => {
  const page = strip("apps/mobile/app/check-email.tsx");

  it("says what the web says, but for what the email's button does", () => {
    const diff = wordDifferences(["src/components/auth/CodeScreen.tsx"], ["apps/mobile/app/check-email.tsx"]);
    expect(diff.shared).toBeGreaterThan(9);
    expect(diff.web).toEqual([
      "If the email has a button, tapping it works too. Been here before?",
      "Sign in",
      "Start again",
      "We've lost track of which email this was for.",
    ]);
    // The website's is a link, which the browser opens by itself.
    expect(diff.phone).toEqual(["Couldn't open that. Open your email app instead.", "If the email only has a button, tap it, then come back and", "Something went wrong."]);
  });

  it("trades the code for a session and goes where the router says, never on a refusal", () => {
    const verify = page.slice(page.indexOf("async function verify("), page.indexOf("async function resend()"));
    expect(verify).toContain('verifyOtp({ email, token: code, type: "email" })');
    expect(page).toMatch(/function onward\(to: [^)]*\) \{\s*router\.dismissAll\(\);\s*router\.replace\(to\);/);
    expect(page).toContain('onPress={() => onward(next)}>{isMember(email) ? "Go to Home" : "Make your profile"}<');
    expect(verify).toMatch(/if \(err\) \{[\s\S]*?return;\s*\}\s*const to = routeAfterSignIn\(data\.session\);\s*if \(kind === "signin"\) onward\(to\);\s*else setNext\(to\);/);
  });

  it("a member who typed their own email goes Home on the web, not to a second profile", () => {
    // A full page load, which jsdom does not follow.
    expect(readFileSync("src/components/auth/CodeScreen.tsx", "utf8")).toContain('window.location.href = kind === "signup" ? (isMember(email) ? "/home" : "/setup-profile")');
  });

  it("a sign-in code never makes an account, and a second one waits its turn", () => {
    const resend = page.slice(page.indexOf("async function resend()"), page.indexOf("return (\n    <FlowScreen"));
    expect(resend).toMatch(/if \(wait > 0 \|\| done\) return;/);
    expect(resend).toMatch(/resend\(\{ type: "signup", email,/);
    expect(resend).toMatch(/signInWithOtp\(\{ email, options: \{ shouldCreateUser: false \} \}\)/);
  });

  it("both ways in lead here", () => {
    const card = strip("apps/mobile/src/auth/AuthCard.tsx");
    expect(card).toContain('router.push({ pathname: "/check-email", params: { email: email.trim(), kind: "signup" } });');
    expect(card).toContain('router.push({ pathname: "/check-email", params: { email: address, kind: "signin" } });');
  });
});

describe("the first people to follow", () => {
  /** A query that answers the same however it is narrowed, and remembers how it was. */
  function db(answers: Record<string, unknown[]>, suggested: unknown[]) {
    const calls: { table: string; op: string; args: unknown[] }[] = [];
    const from = (table: string) => {
      const q: Record<string, unknown> = {
        then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: answers[table] ?? [], error: null }).then(ok),
      };
      for (const op of ["select", "eq", "neq", "not", "in", "or", "order", "limit"]) {
        q[op] = (...args: unknown[]) => (calls.push({ table, op, args }), q);
      }
      // The one row read is the new account's own.
      q.maybeSingle = () => Promise.resolve({ data: { profile_tags: ["Creator"] }, error: null });
      return q;
    };
    return { calls, client: { from, rpc: () => Promise.resolve({ data: suggested, error: null }) } as never };
  }
  const who = (id: string) => ({ id, display_name: id, username: id, avatar_hue: 1, avatar_url: null, bio: null, profile_tags: [] });

  it("people like them come with up to three of their newest pictures", async () => {
    const post = (user_id: string, n: number) => ({ user_id, image_url: `${user_id}${n}`, image_urls: null });
    const { client } = db({ posts: [post("a", 1), post("a", 2), post("b", 1), post("a", 3), post("a", 4)] }, [who("a"), who("b")]);
    const people = await loadFirstPeople(client, "me");
    // And with what they have in common, read from both profiles.
    const like = db({}, [{ ...who("a"), profile_tags: ["Creator"] }, who("b")]);
    expect((await loadFirstPeople(like.client, "me")).map((p) => p.why)).toEqual(["A creator, like you", null]);
    expect(like.calls).toContainEqual({ table: "profiles", op: "eq", args: ["id", "me"] });
    expect(people.map((p) => [p.id, p.photos])).toEqual([
      ["a", ["a1", "a2", "a3"]],
      ["b", ["b1"]],
    ]);
  });

  it("with nothing to go on: recent finished profiles, never yourself or someone already followed", async () => {
    const { client, calls } = db({ profiles: [who("c")], follows: [{ following_id: "z" }] }, []);
    expect((await loadFirstPeople(client, "me")).map((p) => p.id)).toEqual(["c"]);
    const asked = calls.filter((c) => c.table === "profiles");
    expect(asked).toContainEqual({ table: "profiles", op: "neq", args: ["id", "me"] });
    expect(asked).toContainEqual({ table: "profiles", op: "eq", args: ["profile_completed", true] });
    expect(asked).toContainEqual({ table: "profiles", op: "not", args: ["id", "in", "(z)"] });
  });

  it("a few people like them are topped up with recent ones, once each and after them", async () => {
    const { client } = db({ profiles: [who("b"), who("c"), who("d")] }, [who("a"), who("b")]);
    expect((await loadFirstPeople(client, "me")).map((p) => p.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("stops at a dozen", async () => {
    const { client } = db({}, Array.from({ length: 20 }, (_, i) => who(`p${i}`)));
    expect(await loadFirstPeople(client, "me")).toHaveLength(12);
  });

  it("a list that fails goes on to the last screen, and a refused follow is taken back", () => {
    const page = strip("apps/mobile/app/find-people.tsx");
    expect(page).toMatch(/if \(found\.length === 0\) router\.replace\("\/arrive"\);/);
    // The same steps as the web's, which signup-steps.test.ts drives.
    const web = strip("src/components/onboarding/FollowSuggestions.tsx");
    const steps = (src: string, name: string) => {
      const from = src.indexOf(`function ${name}(`);
      return src
        .slice(from, src.indexOf("\n  }\n", from))
        .replace(/^\s*setError\(null\);\n/gm, "")
        .replace(/toast\((.*), "error"\);/g, "setError($1);")
        .replace('router.push("/onboarding/arrive")', 'router.replace("/arrive")');
    };
    for (const name of ["mark", "send", "leave", "onward", "follow", "undo", "pass"]) {
      expect(steps(web, name).length, name).toBeGreaterThan(60);
      expect(steps(page, name), name).toBe(steps(web, name));
    }
  });
});
