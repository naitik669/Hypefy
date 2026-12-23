// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  askWhetherIn,
  changeProblem,
  confirmEmailCode,
  confirmPassword,
  spendBackupCode,
  type ProofDb,
  type ProofSide,
} from "@hypefy/core/session-proofs";
import { turnOff, type SecurityAuth } from "@hypefy/core/two-factor";
import { entryFor, stillOwes } from "../apps/mobile/src/auth/entry";

/**
 * A backup code that lets a session in, and "Confirm it's you" that does not
 * sign the browser in twice (23 Dec 2026). What the database allows is
 * session-proofs-db.test.ts.
 */
const jwt = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
const LIVE = jwt({ session_id: "here", aal: "aal1", amr: [{ method: "password" }] });

const log: string[] = [];
beforeEach(() => void (log.length = 0));
const db = (answer: { data?: unknown; error?: unknown } | "offline"): ProofDb => ({
  rpc: async (fn, args) => {
    log.push(`${fn}${args ? ` ${Object.values(args).join()}` : ""}`);
    if (answer === "offline") throw new Error("offline");
    return { data: answer.data ?? null, error: answer.error ?? null };
  },
});
const live = (token: string | null = LIVE) => ({
  getSession: async () => ({ data: { session: token ? { access_token: token } : null } }),
});
const side = (right: boolean, vouch: unknown = null): ProofSide => ({
  auth: {
    signInWithPassword: async ({ email, password }) => (log.push(`side password ${email} ${password}`), { error: right ? null : { message: "x" } }),
    signInWithOtp: async () => ({ error: null }),
    verifyOtp: async ({ token }) => (log.push(`side code ${token}`), { error: right ? null : { message: "x" } }),
  },
  rpc: async (fn, args) => (log.push(`side ${fn} ${args?.p_session}`), { data: null, error: vouch }),
});

describe("spending a backup code", () => {
  it("sends it tidied, and only a clear yes is a yes", async () => {
    expect(await spendBackupCode(db({ data: true }), " AB12C 3DE45 ")).toBeNull();
    expect(log).toEqual(["pass_with_backup_code ab12c-3de45"]);
    for (const data of [false, null, "true"]) {
      expect(await spendBackupCode(db({ data }), "ab12c-3de45")).toMatch(/isn't valid/);
    }
  });

  it("says which kind of no it was", async () => {
    expect(await spendBackupCode(db({ error: { message: "Too many requests, rate limit" } }), "x")).toMatch(/Too many attempts/);
    expect(await spendBackupCode(db({ error: { message: "boom" } }), "x")).toMatch(/Couldn't check/);
    expect(await spendBackupCode(db("offline"), "x")).toMatch(/Couldn't reach/);
    log.length = 0;
    expect(await spendBackupCode(db({ data: true }), "  ")).toBe("Enter a backup code.");
    expect(log).toEqual([]);
  });
});

describe("asking the database whether a session is in", () => {
  it("tells yes, no and could not ask apart", async () => {
    expect(await askWhetherIn(db({ data: true }))).toBe("in");
    expect(await askWhetherIn(db({ data: false }))).toBe("owes");
    expect(await askWhetherIn(db({ error: { code: "PT403" } }))).toBe("owes");
    expect(await askWhetherIn(db({ error: { code: "57014" } }))).toBe("unknown");
    expect(await askWhetherIn(db("offline"))).toBe("unknown");
  });

  const session = (aal: string) => ({ access_token: jwt({ aal }), user: { factors: [{ status: "verified" }] } });
  it("the phone asks only for a session whose token owes a code", async () => {
    expect(await stillOwes(session("aal2"), db({ data: false }))).toBe(false);
    expect(log).toEqual([]);
    expect(await stillOwes(session("aal1"), db({ data: false }))).toBe(true);
    expect(await stillOwes(session("aal1"), db({ data: true }))).toBe(false);
    expect(await stillOwes(session("aal1"), db("offline"))).toBe(false);
  });

  it("and opens the app for one a backup code let in", () => {
    expect(entryFor({ session: session("aal1"), passed: true })).toEqual({ kind: "home" });
    expect(entryFor({ session: session("aal1"), passed: false })).toEqual({ kind: "verify-2fa" });
    expect(entryFor({ session: null, passed: true })).toEqual({ kind: "onboarding" });
  });
});

describe("Confirm it's you", () => {
  it("is typed beside the live session, which is vouched for and never replaced", async () => {
    expect(await confirmPassword(live(), side(true), "me@x.co", "pw")).toBeNull();
    expect(await confirmEmailCode(live(), side(true), "me@x.co", "123 456")).toBeNull();
    expect(log).toEqual([
      "side password me@x.co pw", "side confirm_session here",
      "side code 123456", "side confirm_session here",
    ]);
  });

  it("a wrong answer vouches for nothing", async () => {
    expect(await confirmPassword(live(), side(false), "me@x.co", "pw")).toBe("That password isn't right.");
    expect(await confirmPassword(live(), side(false), "me@x.co", "pw", "Nope.")).toBe("Nope.");
    expect(await confirmEmailCode(live(), side(false), "me@x.co", "111111")).toBe("That code didn't match.");
    expect(log.join()).not.toContain("confirm_session");
  });

  it("a right one the database did not take is not a yes, and signed out asks nothing", async () => {
    expect(await confirmPassword(live(), side(true, { message: "x" }), "me@x.co", "pw")).toMatch(/Couldn't confirm/);
    log.length = 0;
    expect(await confirmPassword(live(null), side(true), "me@x.co", "pw")).toMatch(/signed out/);
    expect(log).toEqual([]);
  });

  it("the auth server's own refusals", () => {
    expect(changeProblem({ code: "reauthentication_needed", message: "m" }, "o")).toMatch(/Sign out, sign in again/);
    expect(changeProblem({ message: "m" }, "o")).toBe("m");
    expect(changeProblem({}, "o")).toBe("o");
  });
});

describe("removing an authenticator that is lost", () => {
  const auth = (refused: boolean) =>
    ({ mfa: { unenroll: async () => (log.push("unenroll"), { error: refused ? { message: "aal2" } : null }) } }) as unknown as SecurityAuth;

  it("the database does it when the auth server will not", async () => {
    expect(await turnOff(auth(true), db({}), "f1")).toBe(true);
    expect(log.slice(0, 3)).toEqual(["unenroll", "remove_authenticator f1", "clear_mfa_recovery_codes"]);
    log.length = 0;
    expect(await turnOff(auth(false), db({}), "f1")).toBe(true);
    expect(log.join()).not.toContain("remove_authenticator");
  });

  it("refused by both, it is still on and the codes still work", async () => {
    expect(await turnOff(auth(true), db({ error: { message: "x" } }), "f1")).toBe(false);
    expect(log).toEqual(["unenroll", "remove_authenticator f1"]);
    expect(await turnOff(auth(true), db({ error: { message: "x" } }), "f1", true)).toBe(false);
  });
});

// ── The website's gate ───────────────────────────────────────────────
const gate = vi.hoisted(() => ({ token: "", factors: [] as object[], answer: {} as { data?: unknown; error?: unknown }, asked: 0 }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: "me", factors: gate.factors, app_metadata: {} } }, error: null }),
      getSession: async () => ({ data: { session: { access_token: gate.token } } }),
    },
    rpc: async () => (gate.asked++, { data: gate.answer.data ?? null, error: gate.answer.error ?? null }),
  }),
}));

describe("the website's gate", () => {
  const visit = async (aal: string, answer: typeof gate.answer) => {
    Object.assign(gate, { token: jwt({ aal }), factors: [{ status: "verified" }], answer, asked: 0 });
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://db");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    const { updateSession } = await import("@/lib/supabase/middleware");
    const res = await updateSession(new NextRequest("http://x/home"));
    return new URL(res.headers.get("location") ?? "http://x/in").pathname;
  };

  it("lets in a session the database says is in, and no other", async () => {
    expect(await visit("aal1", { data: true })).toBe("/in");
    expect(await visit("aal1", { data: false })).toBe("/verify-2fa");
    expect(await visit("aal1", { error: { code: "x" } })).toBe("/verify-2fa");
  });

  it("asks nothing for a session that owes nothing", async () => {
    expect(await visit("aal2", { data: false })).toBe("/in");
    expect(gate.asked).toBe(0);
  });
});
