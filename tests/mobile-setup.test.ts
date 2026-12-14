import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { entryFor, loadProfileGate, routeFor } from "../apps/mobile/src/auth/entry";
import {
  HUES,
  MAX_TAGS,
  STEPS,
  canAdvance,
  checkUsername,
  cleanUsername,
  saveSetup,
  statusBeforeChecking,
  toggleTag,
  type SetupClient,
  type SetupForm,
} from "../apps/mobile/src/onboarding/setup";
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

const complete = { date_of_birth: "2000-01-01", profile_completed: true };

describe("where a signed-in launch goes", () => {
  const s = { user: { id: "u1" } };

  it("no date of birth: the age prompt first, even before setup", () => {
    expect(entryFor({ session: s, profile: { date_of_birth: null, profile_completed: false } })).toEqual({
      kind: "age-check",
    });
    expect(entryFor({ session: s, profile: { date_of_birth: null, profile_completed: true } }).kind).toBe(
      "age-check",
    );
  });

  it("a date but an unfinished profile: setup", () => {
    expect(entryFor({ session: s, profile: { date_of_birth: "2000-01-01", profile_completed: false } })).toEqual({
      kind: "setup-profile",
    });
    expect(entryFor({ session: s, profile: { date_of_birth: "2000-01-01", profile_completed: null } }).kind).toBe(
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
    for (const r of ["/age-check", "/setup-profile"]) {
      expect(existsSync(`apps/mobile/app${r}.tsx`), `${r} has no screen`).toBe(true);
    }
  });
});

describe("reading the two columns", () => {
  function gateClient(answer: { data: unknown; error: unknown }) {
    const asked: { table?: string; columns?: string; eq?: [string, string] } = {};
    const client = {
      from(table: string) {
        asked.table = table;
        return {
          select(columns: string) {
            asked.columns = columns;
            return {
              eq(column: string, value: string) {
                asked.eq = [column, value];
                return { maybeSingle: () => Promise.resolve(answer) };
              },
            };
          },
        };
      },
    };
    return { client, asked };
  }

  it("asks the account's own row for exactly the two columns", async () => {
    const { client, asked } = gateClient({ data: complete, error: null });
    expect(await loadProfileGate(client, "u1")).toEqual(complete);
    expect(asked).toEqual({ table: "profiles", columns: "date_of_birth, profile_completed", eq: ["id", "u1"] });
  });

  it("a failed read or no row is null, never a half-filled gate", async () => {
    expect(await loadProfileGate(gateClient({ data: null, error: { message: "x" } }).client, "u1")).toBeNull();
    expect(await loadProfileGate(gateClient({ data: null, error: null }).client, "u1")).toBeNull();
    // An error is a failure even if a row came with it.
    expect(await loadProfileGate(gateClient({ data: complete, error: { message: "x" } }).client, "u1")).toBeNull();
  });
});

type Call = { op: string; table: string; args?: unknown; filters: [string, unknown][] };
function fake(answer: { data?: unknown; error: { code?: string; message?: string } | null }) {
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
  bio: "  ",
  tags: ["Designer"],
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

describe("the steps", () => {
  const f = (o: Partial<SetupForm>): SetupForm => ({ ...form, ...o });

  it("name needs two characters; username needs a free, well-formed one", () => {
    expect(canAdvance(0, f({ displayName: " a " }), "idle")).toBe(false);
    expect(canAdvance(0, f({ displayName: "ab" }), "idle")).toBe(true);
    expect(canAdvance(1, f({ username: "ana" }), "checking")).toBe(false);
    expect(canAdvance(1, f({ username: "ana" }), "taken")).toBe(false);
    expect(canAdvance(1, f({ username: "ana" }), "available")).toBe(true);
    expect(canAdvance(1, f({ username: "a" }), "available")).toBe(false);
  });

  it("the optional steps never block", () => {
    for (const step of [2, 3, 4]) expect(canAdvance(step, f({}), "idle")).toBe(true);
  });

  it("tags stop at the cap, and a picked one comes off", () => {
    const full = ["A", "B", "C"];
    expect(toggleTag(full, "D")).toEqual(full);
    expect(toggleTag(full, "B")).toEqual(["A", "C"]);
    expect(toggleTag([], "A")).toEqual(["A"]);
    expect(MAX_TAGS).toBe(3);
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
        avatar_hue: 150,
        avatar_url: null,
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
  const stepper = readFileSync("src/components/onboarding/SetupStepper.tsx", "utf8");
  const action = readFileSync("src/app/setup-profile/actions.ts", "utf8");

  it("the same steps, labels and colours", () => {
    for (const s of STEPS) {
      expect(stepper).toContain(`{ key: "${s.key}", label: "${s.label}", optional: ${s.optional} }`);
    }
    expect(stepper).toContain(`const HUES = [${HUES.join(", ")}];`);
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
      /const first = entryFor\(\{ session, error \}\);\s*if \(first\.kind !== "home" \|\| !session\) return first;\s*const profile = await loadProfileGate\(supabase as never, session\.user\.id\);\s*return entryFor\(\{ session, error, profile \}\);/,
    );
  });

  it("setup saves through saveSetup and leaves only when it is saved", () => {
    const src = body("apps/mobile/app/setup-profile.tsx");
    expect(src).toMatch(
      /const result = await saveSetup\(supabase as never, userId, form\);[\s\S]*?if \(!result\.ok\) \{\s*setError\(result\.error\);\s*return;\s*\}\s*router\.replace\("\/home"\);/,
    );
    // Next is held by the shared rule, not by a local one.
    expect(src).toMatch(/const allowed = canAdvance\(step, form, uStatus\)/);
    expect(src).toMatch(/disabled=\{!allowed\}/);
  });

  it("a refused profile read is said, never drawn as an empty form that would save blanks", () => {
    const src = body("apps/mobile/app/setup-profile.tsx");
    expect(src).toMatch(
      /const \{ data: p, error: readError \} = await supabase\s*\.from\("profiles"\)[\s\S]*?if \(readError\) \{\s*setLoadError\([^;]*\);\s*return;\s*\}\s*setUserId\(id\);/,
    );
  });

  it("the age prompt saves through submitDob and goes back through the entry router", () => {
    const src = body("apps/mobile/app/age-check.tsx");
    expect(src).toMatch(
      /const result = await submitDob\(supabase as never, dob\);[\s\S]*?if \(!result\.ok\) \{\s*setError\(result\.error\);\s*return;\s*\}\s*router\.replace\("\/"\);/,
    );
  });
});
