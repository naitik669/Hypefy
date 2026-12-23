import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import {
  entryFor,
  owesSecondFactor,
  routeAfterSignIn,
  routeFor,
} from "../apps/mobile/src/auth/entry";
import {
  cleanCode,
  findTotpFactor,
  missMessage,
  verifyCode,
  type MfaAuth,
} from "../apps/mobile/src/auth/second-factor";

/**
 * Two-factor on the phone (13 Dec 2026).
 *
 * The web's proxy sends an aal1 session with a verified factor to
 * /verify-2fa. The phone had no such step, so a two-factor account signed in
 * there with its password alone. These drive the decision and the exchange
 * with real-shaped sessions and a fake auth client; the screens are read as
 * source only for the wiring a Node test cannot run.
 */

/** A token shaped like GoTrue's, carrying only the claim the gate reads. */
function token(aal: string): string {
  const b64 = (o: object) =>
    Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${b64({ alg: "HS256" })}.${b64({ aal, sub: "u1" })}.sig`;
}

const verified = [{ id: "f1", factor_type: "totp", status: "verified" }];
const session = (aal: string, factors: unknown[] = verified) => ({
  access_token: token(aal),
  user: { id: "u1", factors },
});

describe("which sessions owe a code", () => {
  it("a verified authenticator and an aal1 token: the code screen first", () => {
    expect(owesSecondFactor(session("aal1"))).toBe(true);
    expect(entryFor({ session: session("aal1"), error: null })).toEqual({ kind: "verify-2fa" });
    expect(routeFor({ kind: "verify-2fa" })).toBe("/verify-2fa");
    expect(routeAfterSignIn(session("aal1"))).toBe("/verify-2fa");
  });

  it("once the code is in (aal2), the entry router, which goes on to the feed", () => {
    expect(entryFor({ session: session("aal2"), error: null })).toEqual({ kind: "home" });
    // 14 Dec: "/" rather than "/home", so the age check and setup still apply.
    expect(routeAfterSignIn(session("aal2"))).toBe("/");
  });

  it("no authenticator, or an abandoned (unverified) one, owes nothing", () => {
    expect(routeAfterSignIn(session("aal1", []))).toBe("/");
    expect(routeAfterSignIn(session("aal1", [{ id: "f", factor_type: "totp", status: "unverified" }]))).toBe("/");
    expect(routeAfterSignIn({ access_token: token("aal1"), user: {} })).toBe("/");
  });

  it("a token that cannot be read is not taken as aal2", () => {
    expect(owesSecondFactor({ access_token: "garbage", user: { factors: verified } })).toBe(true);
  });

  it("a read failure is still a failure, and no session is still onboarding", () => {
    expect(entryFor({ session: session("aal1"), error: { message: "x" } }).kind).toBe("failed");
    expect(entryFor({ session: null, error: null })).toEqual({ kind: "onboarding" });
  });
});

function fakeAuth(opts: { factors?: { id: string; factor_type: string; status: string }[]; verifyError?: unknown }) {
  const calls: { factorId: string; code: string }[] = [];
  const auth: MfaAuth = {
    mfa: {
      listFactors: () => Promise.resolve({ data: { all: opts.factors ?? [] }, error: null }),
      challengeAndVerify: (args) => {
        calls.push(args);
        return Promise.resolve({ error: opts.verifyError ?? null });
      },
    },
  };
  return { auth, calls };
}

describe("the code exchange", () => {
  it("challenges the verified TOTP factor, not an unverified or other one", async () => {
    const { auth } = fakeAuth({
      factors: [
        { id: "phone", factor_type: "phone", status: "verified" },
        { id: "old", factor_type: "totp", status: "unverified" },
        { id: "good", factor_type: "totp", status: "verified" },
      ],
    });
    expect(await findTotpFactor(auth)).toBe("good");
    expect(await findTotpFactor(fakeAuth({ factors: [] }).auth)).toBeNull();
  });

  it("sends only the six digits, to that factor", async () => {
    const { auth, calls } = fakeAuth({});
    expect(await verifyCode(auth, "good", " 123-456 ", 0)).toEqual({ ok: true });
    expect(calls).toEqual([{ factorId: "good", code: "123456" }]);
  });

  it("a short code or no factor sends nothing", async () => {
    const { auth, calls } = fakeAuth({});
    expect((await verifyCode(auth, "good", "123", 0)).ok).toBe(false);
    expect((await verifyCode(auth, null, "123456", 0)).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("a wrong code is a miss, worded as the web's, and the third says why", async () => {
    const { auth } = fakeAuth({ verifyError: { message: "Invalid TOTP code" } });
    expect(await verifyCode(auth, "good", "123456", 0)).toEqual({
      ok: false,
      missed: true,
      error: "That code didn't match. They change every 30 seconds.",
    });
    const third = await verifyCode(auth, "good", "123456", 2);
    expect(third.ok === false && third.error).toMatch(/clock is set manually/);
    expect(missMessage(1)).toBe(missMessage(0));
  });

  it("cleanCode keeps at most six digits", () => {
    expect(cleanCode("12a34 5678")).toBe("123456");
  });

  it("the web's card uses the same words", () => {
    const web = readFileSync("src/components/auth/Verify2faCard.tsx", "utf8");
    expect(web).toContain(missMessage(0));
    expect(web).toContain(missMessage(2));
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

describe("every way in goes through the step", () => {
  it("password sign-in and a signed-in sign-up route by the session they got", () => {
    const src = body("apps/mobile/src/auth/AuthCard.tsx");
    expect(src).toMatch(/const \{ data: signedIn, error: err \} = await signInWithName\(/);
    expect(src).toMatch(/router\.replace\(routeAfterSignIn\(signedIn\.session\)\)/);
    expect(src).toMatch(/if \(data\.session\) \{\s*router\.replace\(routeAfterSignIn\(data\.session\)\);/);
    expect(src, "a sign-in path goes straight to the feed again").not.toMatch(/router\.replace\("\/home"\)/);
  });

  it("Google comes back through the callback, which routes by the stored session", () => {
    const src = body("apps/mobile/app/auth/callback.tsx");
    expect(src).toMatch(/return \{ kind: "done" as const, to: routeAfterSignIn\(stored\.session\) \}/);
    expect(src).toMatch(/if \(next\.kind === "done"\) router\.replace\(next\.to\)/);
  });

  it("launch goes through entryFor, whose route includes the code screen", () => {
    const src = body("apps/mobile/app/index.tsx");
    expect(src).toMatch(/const passed = !!session && !error && !\(await stillOwes\(session, supabase as unknown as ProofDb\)\);\s*const first = entryFor\(\{ session, error, passed \}\);/);
    expect(src).toMatch(/const to = routeFor\(next\);\s*if \(to\) router\.replace\(to\);/);
  });

  it("the code screen exists, checks through verifyCode, and moves on only on success", () => {
    const path = "apps/mobile/app/verify-2fa.tsx";
    expect(existsSync(path)).toBe(true);
    const src = body(path);
    expect(src).toMatch(
      /const result = await verifyCode\(supabase\.auth, factorId, code, misses\);[\s\S]*?if \(!result\.ok\) \{[\s\S]*?return;\s*\}\s*router\.replace\("\/"\);/,
    );
    // And it can be left without the code.
    expect(src).toMatch(/await supabase\.auth\.signOut\(\)[\s\S]*?router\.replace\("\/onboarding"\)/);
  });
});

describe("the code screen hands over the part of the client that has two-factor", () => {
  it("which is supabase.auth, and never behind a cast that hides the mistake", () => {
    /*
     * The screen passed the whole client `as never`. Two-factor lives on
     * supabase.auth, so the lookup threw, the screen swallowed it, and
     * Continue never turned on. The fakes above have .mfa themselves, so none
     * of them could see it. With the cast gone the type check sees it too.
     */
    const client = createClient("https://placeholder.supabase.co", "k", { auth: { persistSession: false } });
    expect(typeof client.auth.mfa.listFactors).toBe("function");
    expect("mfa" in client).toBe(false);

    const screen = readFileSync("apps/mobile/app/verify-2fa.tsx", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1");
    const handed = [...screen.matchAll(/\b(findTotpFactor|verifyCode)\(([^,)]*)/g)].map((m) => [m[1], m[2]]);
    expect(handed).toEqual([["findTotpFactor", "supabase.auth"], ["verifyCode", "supabase.auth"]]);
  });
});
