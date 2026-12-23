// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  finishEmailStep,
  passEmailStep,
  startEmailStep,
  stillIn,
  stopEmailStep,
  turnOffWords,
  type EmailStepAuth,
  type EmailStepDb,
  type SideClient,
} from "@hypefy/core/email-step";
import { emailStepOn, inboxProven, needsSecondFactor } from "@hypefy/core/mfa-gate";
import { stepUpMethod } from "@hypefy/core/step-up";
import { confirmEnrol, loadTwoFactor, turnOff, type SecurityAuth } from "@hypefy/core/two-factor";
import { owesSecondFactor } from "../apps/mobile/src/auth/entry";

/**
 * Email codes as a second step (23 Dec 2026): the steps both clients share,
 * driven against fakes, and the website's code screen, mounted. What the
 * database allows is email-step-db.test.ts.
 */

const jwt = (claims: object) => `h.${btoa(JSON.stringify(claims)).replace(/=+$/, "")}.s`;
const PASSWORD = jwt({ session_id: "old", aal: "aal1", amr: [{ method: "password" }] });
const CODE = jwt({ session_id: "new", aal: "aal1", amr: [{ method: "otp" }] });
const APP = jwt({ session_id: "app", aal: "aal2", amr: [{ method: "password" }, { method: "totp" }] });

const log: string[] = [];
const fails = new Set<string>();
/** A client whose verifyOtp swaps in the session the code starts, as the real one does. */
function client(name: string, token: string | null) {
  let session = token ? { access_token: token, refresh_token: "r" } : null;
  const err = (k: string) => (fails.has(k) ? { message: "x" } : null);
  const auth = {
    signInWithOtp: async ({ email, options }: { email: string; options: { shouldCreateUser: boolean } }) => {
      log.push(`${name} send ${email} ${options.shouldCreateUser}`);
      return { error: err("send") };
    },
    verifyOtp: async ({ token: t }: { token: string }) => {
      if (t !== "123456") return { error: { message: "no" } };
      session = { access_token: CODE, refresh_token: "r2" };
      return { error: null };
    },
    getSession: async () => ({ data: { session } }),
    setSession: async (s: { access_token: string; refresh_token: string }) => {
      log.push(`${name} takes ${s.access_token === CODE ? "the code's session" : "?"}`);
      if (!err("set")) session = s;
      return { error: err("set") };
    },
    signOut: async ({ scope }: { scope: string }) => void log.push(`${name} signs out ${scope}`),
    refreshSession: async () => void log.push(`${name} refresh`),
  };
  const rpc = async (fn: string, args?: Record<string, unknown>) => {
    log.push(`${name} ${fn}${args ? ` ${Object.values(args).join()}` : ""}`);
    return { data: null, error: err(fn) };
  };
  return { auth, rpc };
}
const main = (token = PASSWORD) => {
  const c = client("main", token);
  return { auth: c.auth as unknown as EmailStepAuth, db: { rpc: c.rpc } as EmailStepDb, raw: c.auth };
};
const side = () => client("side", null) as unknown as SideClient;

beforeEach(() => {
  log.length = 0;
  fails.clear();
});

describe("turning it on", () => {
  it("tells the database first, then emails, and never makes an account", async () => {
    expect(await startEmailStep(main().db, side(), "me@x.co")).toEqual({ ok: true, wait: 30 });
    expect(log).toEqual(["main start_email_step", "side send me@x.co false"]);
  });

  it("sends nothing if the database refused, and says so if the email failed", async () => {
    fails.add("start_email_step");
    expect(await startEmailStep(main().db, side(), "me@x.co")).toEqual({ ok: false, error: expect.stringMatching(/Couldn't turn it on/) });
    expect(log).toHaveLength(1);
    fails.clear();
    fails.add("send");
    expect(await startEmailStep(main().db, side(), "me@x.co")).toEqual({ ok: false, error: expect.stringMatching(/Couldn't send/) });
  });

  const finish = (code: string, hasAuthenticator = false) => {
    const m = main(hasAuthenticator ? APP : PASSWORD);
    return finishEmailStep({ auth: m.auth, db: m.db, side: side(), email: "me@x.co", code, hasAuthenticator });
  };

  it("the code's own session turns it on, and this browser carries on with it", async () => {
    expect(await finish("123 456")).toBeNull();
    expect(log).toEqual(["side finish_email_step", "main takes the code's session", "main take_over_session"]);
  });

  it("with an authenticator this session still counts, so it is left alone", async () => {
    expect(await finish("123456", true)).toBeNull();
    expect(log).toEqual(["side finish_email_step", "side signs out local"]);
  });

  it("a wrong code, or a refusal, touches nothing", async () => {
    expect(await finish("000000")).toBe("That code didn't match.");
    expect(log).toEqual([]);
    fails.add("finish_email_step");
    expect(await finish("123456")).toMatch(/Couldn't turn it on/);
    expect(log).toEqual(["side finish_email_step"]);
  });

  it("does not end its own session when the new one could not be taken", async () => {
    fails.add("set");
    expect(await finish("123456")).toBeNull();
    expect(log).not.toContain("main take_over_session");
  });
});

describe("signing in, and off again", () => {
  it("ends the password session, not the one the code started", async () => {
    const m = main();
    expect(await passEmailStep(m.auth, m.db, "me@x.co", "123456")).toBeNull();
    expect(log).toEqual(["main end_my_session old"]);
  });

  it("a wrong code ends nothing; failed tidying is not a failed sign-in", async () => {
    const m = main();
    expect(await passEmailStep(m.auth, m.db, "me@x.co", "1")).toBe("That code didn't match.");
    expect(log).toEqual([]);
    const broken = { rpc: () => Promise.reject(new Error("offline")) } as unknown as EmailStepDb;
    expect(await passEmailStep(m.auth, broken, "me@x.co", "123456")).toBeNull();
  });

  it("off only when the database says so", async () => {
    expect(await stopEmailStep(main().db)).toBe(true);
    fails.add("stop_email_step");
    expect(await stopEmailStep(main().db)).toBe(false);
  });

  it("after the authenticator goes, only an emailed or a backup code keeps a session in", async () => {
    const answers = (data: unknown): EmailStepDb => ({ rpc: async (fn) => (log.push(fn), { data, error: null }) });
    expect(await stillIn(main(CODE).raw, answers(false))).toBe(true);
    expect(await stillIn(main(APP).raw, answers(false))).toBe(false);
    expect(await stillIn(main(APP).raw, answers(true))).toBe(true);
    expect(log).toEqual(["main refresh", "main refresh", "second_factor_ok", "main refresh", "second_factor_ok"]);
  });

  it("the question says what is left", () => {
    expect(turnOffWords("email")).toMatch(/from your email/);
    expect(turnOffWords("authenticator")).toMatch(/authenticator app/);
    expect(turnOffWords(null)).toMatch(/password alone.*backup codes stop/);
  });
});

describe("the authenticator beside it", () => {
  const calls = (emailOn: unknown, factors: object[] = []) => {
    const seen: string[] = [];
    const auth = {
      mfa: {
        listFactors: async () => (seen.push("list"), { data: { all: factors }, error: null }),
        challengeAndVerify: async () => ({ error: null }),
        unenroll: async () => (seen.push("unenroll"), { error: null }),
      },
    } as unknown as SecurityAuth;
    const db = {
      rpc: async (fn: string) => {
        seen.push(fn);
        if (fails.has(fn)) return { data: null, error: { message: "x" } };
        return { data: fn === "email_step_on" ? emailOn : fn === "mfa_recovery_codes_remaining" ? 4 : null, error: null };
      },
    };
    return { auth, db, seen };
  };

  it("loads: strangers' authenticators go before the list is read", async () => {
    const c = calls(true);
    expect(await loadTwoFactor(c.auth, c.db)).toEqual({ stage: "on", factorId: null, email: true, remaining: 4 });
    expect(c.seen.indexOf("drop_unknown_authenticators")).toBeGreaterThan(-1);
    expect(c.seen.indexOf("drop_unknown_authenticators")).toBeLessThan(c.seen.indexOf("list"));
  });

  it.each(["email_step_on", "drop_unknown_authenticators"])("%s failing is 'failed', never 'off'", async (fn) => {
    fails.add(fn);
    const c = calls(true);
    expect(await loadTwoFactor(c.auth, c.db)).toEqual({ stage: "failed" });
  });

  it("a new one is kept only when email is on, and one that could not be is an error", async () => {
    const on = calls(true);
    expect(await confirmEnrol(on.auth, on.db, "f1", "123456", 0, true)).toBeNull();
    expect(on.seen).toContain("keep_authenticator");
    const off = calls(false);
    expect(await confirmEnrol(off.auth, off.db, "f1", "123456", 0, false)).toBeNull();
    expect(off.seen).not.toContain("keep_authenticator");
    fails.add("keep_authenticator");
    expect(await confirmEnrol(on.auth, on.db, "f1", "123456", 0, true)).toBeTruthy();
  });

  it("turning it off keeps the backup codes, and alerts while it still may", async () => {
    const c = calls(true);
    expect(await turnOff(c.auth, c.db, "f1", true)).toBe(true);
    expect(c.seen).not.toContain("clear_mfa_recovery_codes");
    expect(c.seen[0]).toBe("log_security_alert");
    expect(c.seen).toContain("unenroll");
  });
});

describe("who owes a code", () => {
  const ask = (accessToken: string, emailStep: boolean, factors: { status: string }[] = []) =>
    needsSecondFactor({ hasUser: true, userError: false, factors, emailStep, accessToken, isProtected: true, enforce: true });
  const f = [{ status: "verified" }];

  it("the same answers as the database", () => {
    expect(ask(PASSWORD, true)).toBe(true);
    expect(ask(CODE, true)).toBe(false);
    expect(ask(APP, true, f)).toBe(false);
    expect(ask(APP, true)).toBe(true);
    expect(ask(PASSWORD, false)).toBe(false);
    // Without the email step, an emailed code does not stand in for the app.
    expect(ask(CODE, false, f)).toBe(true);
  });

  it("the phone asks the same", () => {
    const session = (access_token: string) => ({ access_token, user: { id: "u", factors: [], app_metadata: { email_step: true } } });
    expect(owesSecondFactor(session(PASSWORD))).toBe(true);
    expect(owesSecondFactor(session(CODE))).toBe(false);
  });

  it("reads the flag from the part a person cannot write", () => {
    expect(emailStepOn({ app_metadata: { email_step: true } })).toBe(true);
    expect(emailStepOn({ app_metadata: { email_step: "yes" } })).toBe(false);
    expect(emailStepOn({ user_metadata: { email_step: true } } as never)).toBe(false);
    expect(inboxProven(null)).toBe(false);
  });

  it("'Confirm it's you' asks for the emailed code, not the password", () => {
    const identities = [{ provider: "email" }];
    expect(stepUpMethod({ factors: [], identities, emailStep: true })).toBe("email_code");
    expect(stepUpMethod({ factors: [], identities, emailStep: false })).toBe("password");
  });
});

// ── The website's code screen ────────────────────────────────────────
const page = vi.hoisted(() => ({ factors: [] as object[], step: true, offline: false, sendError: null as { message: string } | null, person: null as object | null, asked: [] as unknown[], log: [] as string[] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, replace() {}, refresh() {} }) }));
vi.mock("@/lib/supabase/client", () => {
  const c = {
    auth: {
      mfa: { listFactors: async () => ({ data: { all: page.factors }, error: null }) },
      getUser: async () => page.offline ? { data: { user: null }, error: { message: "x" } } : ({ data: { user: { email: "me@x.co", app_metadata: { email_step: page.step } } }, error: null }),
      getSession: async () => ({ data: { session: { user: { id: "u1" } } } }),
      signOut: async () => (page.log.push("sign out"), { error: null }),
      signInWithOtp: async ({ email }: { email: string }) => (page.log.push(`send ${email}`), { error: page.sendError }),
      verifyOtp: async ({ token }: { token: string }) => (page.log.push(`check ${token}`), { error: { message: "no" } }),
    },
    rpc: async () => ({ data: null, error: null }),
  };
  return { createClient: () => c };
});
// Signed out: the only client a session that owes a code can read a profile with.
vi.mock("@/lib/supabase/side", () => ({
  createSideClient: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: (column: string, value: string) => ({
          maybeSingle: async () => (page.asked.push([table, column, value]), { data: page.person, error: page.person ? null : { message: "x" } }),
        }),
      }),
    }),
  }),
}));
import { Verify2faCard } from "@/components/auth/Verify2faCard";

describe("the code screen", () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  let host: HTMLDivElement;
  let root: Root;
  const settle = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
  const button = (t: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === t);
  const press = async (t: string) => {
    expect(button(t), t).toBeTruthy();
    await act(async () => button(t)!.click());
    await settle();
  };
  async function open(factors: object[], step = true, more: Partial<typeof page> = {}) {
    Object.assign(page, { factors, step, log: [], sendError: null, person: null, asked: [], ...more });
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    await act(async () => root.render(createElement(Verify2faCard)));
    await settle();
  }
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });
  const APP_ON = [{ id: "f1", factor_type: "totp", status: "verified" }];

  it("email only: the code goes at once, and a wrong one is said", async () => {
    await open([]);
    expect(page.log).toEqual(["send me@x.co"]);
    expect(host.textContent).toContain("We sent a code to me@x.co.");
    expect(button("Use your authenticator app instead")).toBeUndefined();
    const input = host.querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "111111");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press("Continue");
    expect(page.log).toContain("check 111111");
    expect(host.textContent).toContain("That code didn't match.");
    await press("Use a backup code");
    expect(host.textContent).toContain("Each one works once.");
    expect(host.textContent).not.toContain("That code didn't match.");
  });

  it("carries on with the person from the password page, read signed out", async () => {
    await open([], true, { person: { id: "u1", display_name: "Riya", username: "riya.draws", avatar_url: null, avatar_hue: null, banner_url: "https://x.co/b.webp" } });
    expect(page.asked).toEqual([["profiles", "id", "u1"]]);
    expect(host.querySelector("h1")!.textContent).toBe("Hi, Riya");
    expect(host.querySelector('img[src="https://x.co/b.webp"]')).toBeTruthy();
  });

  it("still works when the person can't be read, with a way out", async () => {
    await open([]);
    expect(host.querySelector("h1")!.textContent).toBe("One more step");
    expect(host.querySelector("input")).toBeTruthy();
    expect(button("Not you?")).toBeTruthy();
  });

  it("has a Back only while a backup code is typed, and it goes to the code, never out", async () => {
    await open(APP_ON);
    const back = () => host.querySelector<HTMLElement>('[aria-label="Back"]');
    expect(back()).toBeNull();
    await press("Use a backup code");
    await act(async () => back()!.click());
    await settle();
    expect(host.textContent).toContain("Open your authenticator app");
    expect(page.log).toEqual([]);
  });

  it("one sent moments ago is not a failure, and the wait is the server's", async () => {
    await open([], true, { sendError: { message: "For security purposes, you can only request this after 24 seconds." } });
    expect(host.textContent).toContain("We sent a code to me@x.co.");
    expect(host.textContent).not.toContain("Couldn't");
    expect(button("Send a new code in 0:24")!.disabled).toBe(true);
  });

  it("a send that really failed says so, and can be tried again at once", async () => {
    await open([], true, { sendError: { message: "email rate limit exceeded" } });
    expect(host.textContent).toContain("Couldn't send the code.");
    expect(host.textContent).not.toContain("We sent a code");
    expect(button("Send a new code")!.disabled).toBe(false);
  });

  it("both on: the authenticator first, and an email only when asked for, once", async () => {
    await open(APP_ON);
    expect(host.textContent).toContain("Open your authenticator app");
    expect(page.log).toEqual([]);
    await press("Email me a code instead");
    expect(page.log).toEqual(["send me@x.co"]);
    await press("Use your authenticator app instead");
    await press("Email me a code instead");
    expect(page.log).toEqual(["send me@x.co"]);
    // Half a minute, on the button, before another can be asked for.
    expect(button("Send a new code in 0:30")!.disabled).toBe(true);
    const later = Date.now() + 31_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => later);
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    clock.mockRestore();
    await press("Send a new code");
    expect(page.log).toHaveLength(2);
    expect(button("Send a new code in 0:30")).toBeTruthy();
  });

  it("says so when the ways in could not be read", async () => {
    page.offline = true;
    await open([]);
    page.offline = false;
    expect(host.textContent).toContain("Couldn't reach Hypefy");
    // Nothing asks for a code that nobody was sent.
    expect(host.querySelector("input")).toBeNull();
    expect(button("Try again")).toBeTruthy();
    expect(page.log).toEqual([]);
  });

  it("the authenticator alone: email is not offered", async () => {
    await open(APP_ON, false);
    expect(button("Email me a code instead")).toBeUndefined();
  });
});
