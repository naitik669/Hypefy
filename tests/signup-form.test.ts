// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EMAIL_PROBLEM, FIX_EMAIL, googleMissing, looksLikeEmail, MIN_PASSWORD, signupMissing } from "@/lib/signup-check";

/**
 * The sign-up form: a button that says why it is not ready, one password
 * rule for the whole app, and no telling a stranger whether an email address
 * already has an account.
 */

const nav = vi.hoisted(() => ({ pushed: [] as string[] }));
const auth = vi.hoisted(() => ({
  codes: [] as unknown[],
  signUps: [] as { email: string; password: string; options?: { data?: Record<string, unknown> } }[],
  result: { data: { user: { id: "u1", identities: [] as unknown[] }, session: null }, error: null } as unknown,
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: (to: string) => nav.pushed.push(to), refresh() {} }) }));
vi.mock("@/lib/native", () => ({ isNative: () => false }));
vi.mock("@/lib/native-auth", () => ({ startNativeGoogleSignIn: async () => null }));
vi.mock("@/lib/pending-oauth", () => ({ stashPendingOAuth: () => {} }));
vi.mock("@/lib/saved-accounts", () => ({ saveSession: () => {}, SAVED_PROFILE_COLUMNS: "" }));
vi.mock("@/lib/e2ee/vault", () => ({ confirmRecovery: async () => true, ensureEncryption: async () => ({ state: "none" }) }));
vi.mock("@/components/e2ee/RecoveryCodeScreen", () => ({ RecoveryCodeScreen: () => null }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: () => ({ select: () => ({ in: async () => ({ data: [], error: null }) }) }),
    auth: {
      getSession: async () => ({ data: { session: null } }),
      signInWithOtp: async (a: unknown) => {
        auth.codes.push(a);
        return { error: null };
      },
      signUp: async (a: (typeof auth.signUps)[number]) => {
        auth.signUps.push(a);
        return auth.result;
      },
    },
  }),
}));

const FILLED = { email: "maya@example.test", password: "longenough", dob: "2000-01-01", age: 26, consent: true };

describe("why Create account is not ready", () => {
  it("names one missing thing at a time, in the order the form asks", () => {
    expect(signupMissing({ ...FILLED, email: "" })).toMatch(/email/);
    expect(signupMissing({ ...FILLED, password: "short" })).toBe(`Choose a password of at least ${MIN_PASSWORD} characters.`);
    expect(signupMissing({ ...FILLED, dob: "", age: null })).toMatch(/date of birth/);
    expect(signupMissing({ ...FILLED, consent: false })).toMatch(/Tick the box/);
    expect(signupMissing(FILLED)).toBeNull();
  });

  it("asks again about an address that cannot be one", () => {
    for (const bad of ["maya", "maya@", "maya@gmail", "maya@gmail.", "@gmail.com", "ma ya@gmail.com", "maya@@gmail.com"]) {
      expect(looksLikeEmail(bad), bad).toBe(false);
    }
    for (const good of ["maya@gmail.com", " maya.r+x@mail.co.uk "]) expect(looksLikeEmail(good), good).toBe(true);
    expect(signupMissing({ ...FILLED, email: "maya@gmail" })).toBe(FIX_EMAIL);
  });

  it("tells Google sign-up a birthday is missing, not that it is too young", () => {
    expect(googleMissing({ age: null, consent: true })).toMatch(/Add your birthday/);
    expect(googleMissing({ age: 12, consent: true })).toMatch(/at least 13/);
    expect(googleMissing({ age: 20, consent: false })).toMatch(/Tick the box/);
    expect(googleMissing({ age: 20, consent: true })).toBeNull();
  });

  it("leaves being under 13 to the line that already says it", () => {
    expect(signupMissing({ ...FILLED, age: 11, consent: false })).toBeNull();
  });

  it("holds new passwords to the same length as changed and reset ones", async () => {
    const { readFileSync } = await import("node:fs");
    expect(MIN_PASSWORD).toBe(8);
    expect(readFileSync("src/components/settings/AccountForms.tsx", "utf8")).toContain("newPw.length < 8");
    expect(readFileSync("src/components/auth/ResetPasswordCard.tsx", "utf8")).toContain("password.length < 8");
  });
});

describe("the sign-up form", () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    nav.pushed.length = 0;
    auth.signUps.length = 0;
    auth.codes.length = 0;
    window.history.replaceState(null, "", "/signup");
    window.scrollTo = () => {};
    localStorage.clear();
    sessionStorage.clear();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    document.body.innerHTML = "";
  });

  async function open() {
    const { AuthCard } = await import("@/components/auth/AuthCard");
    await act(async () => root.render(createElement(AuthCard, { mode: "signup" } as never)));
  }
  /** The first screen: claim a name, and go on once it is known to be free. */
  async function claim(name = "maya") {
    await open();
    await fill("input", name);
    await vi.waitFor(() => expect(host.textContent).toContain("It's yours if you want it."));
    await act(async () => submit().click());
  }
  async function fill(selector: string, value: string) {
    const input = host.querySelector(selector) as HTMLInputElement;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  async function birthday() {
    // jsdom has no scrollTo, and the wheels call it when a row is tapped.
    Element.prototype.scrollTo = () => {};
    const tap = async (selector: string, text: string) => {
      const found = [...document.body.querySelectorAll<HTMLElement>(selector)].find((b) => b.textContent?.startsWith(text));
      if (!found) throw new Error(`nothing says ${text}`);
      await act(async () => found.click());
    };
    await tap("button", "Birthday");
    await tap('[aria-label="Year"] button', "2000");
    await tap('[aria-label="Month"] button', "Aug");
    await tap('[aria-label="Day"] button', "14");
    await tap("button", "Use August 14, 2000");
  }
  const hint = () => host.querySelector("[data-missing]")?.textContent ?? null;
  const submit = () => host.querySelector('button[type="submit"]') as HTMLButtonElement;

  it("says what is still needed, and stops saying it once everything is in", async () => {
    await claim();
    expect(submit().disabled).toBe(true);
    expect(hint()).toMatch(/email/);
    await fill('input[type="email"]', "maya@example.test");
    await fill('input[type="password"]', "longenough");
    expect(hint()).toMatch(/date of birth/);
    await birthday();
    expect(hint()).toMatch(/Tick the box/);
    await act(async () => (host.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    expect(hint()).toBeNull();
    expect(submit().disabled).toBe(false);
  });

  it("drops the word about a missing birthday once there is one", async () => {
    await claim();
    await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Continue with Google")!.click());
    expect(host.textContent).toContain("Add your birthday first");
    await birthday();
    expect(host.textContent).not.toContain("Add your birthday first");
  });

  it.each(["/signup?fix=1&email=mya%40example.test", "/signup"])("coming back to %s keeps what was typed, the password in memory only", async (back) => {
    await claim();
    await fill('input[type="email"]', "mya@example.test");
    await fill('input[type="password"]', "longenough");
    await birthday();
    await act(async () => (host.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    await act(async () => {
      submit().form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain("longenough");
    await act(async () => root.unmount());
    root = createRoot(host);
    window.history.replaceState(null, "", back);
    await open();
    expect((host.querySelector('input[type="email"]') as HTMLInputElement).value).toBe("mya@example.test");
    expect((host.querySelector('input[type="password"]') as HTMLInputElement).value).toBe("longenough");
    expect(host.textContent).toContain("August 14, 2000");
    expect(hint()).toBeFalsy();
    const { dropClaimedName, readSignupPassword } = await import("@/lib/claimed-name");
    dropClaimedName();
    expect(readSignupPassword()).toBe("");
  });

  it("says what is wrong with the email at the email, once it has been left", async () => {
    await claim();
    await fill('input[type="email"]', "mya@");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(hint()).toBe(FIX_EMAIL);
    await act(async () => host.querySelector('input[type="email"]')!.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(EMAIL_PROBLEM);
    // And why the button is off, still.
    expect(hint()).toBe(FIX_EMAIL);
  });

  it("marks a short password once it has been left, and holds the button until it is long enough", async () => {
    await claim();
    await fill('input[type="email"]', "mya@example.test");
    await fill('input[type="password"]', "seven77");
    await birthday();
    await act(async () => (host.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    expect(submit().disabled).toBe(true);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    await act(async () => host.querySelector('input[type="password"]')!.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    expect(host.querySelector('[role="alert"]')!.textContent).toBe("Use at least 8 characters.");
    await fill('input[type="password"]', "eight888");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(submit().disabled).toBe(false);
  });

  it("shows the password rule from the start, and when it is met", async () => {
    await claim();
    const rule = () => [...host.querySelectorAll(".flow-note")].find((n) => n.textContent === "8 or more characters")!;
    await fill('input[type="password"]', "seven77");
    expect(rule().classList.contains("flow-met")).toBe(false);
    await fill('input[type="password"]', "eight888");
    expect(rule().classList.contains("flow-met")).toBe(true);
  });

  it("asks new accounts for eight characters", async () => {
    await claim();
    expect((host.querySelector('input[type="password"]') as HTMLInputElement).minLength).toBe(8);
  });

  it("does not tell anyone that an email already has an account", async () => {
    // What the provider returns for an address that is already registered,
    // when it is hiding that fact: a user with no identities, and no email.
    await claim();
    await fill('input[type="email"]', "taken@example.test");
    await fill('input[type="password"]', "longenough");
    await birthday();
    await act(async () => (host.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    await act(async () => {
      submit().form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(auth.signUps).toHaveLength(1);
    // The birthday is written once and can't be changed, so it must be the one picked.
    expect(auth.signUps[0].options?.data).toMatchObject({ date_of_birth: "2000-08-14", claimed_username: "maya" });
    // The same screen a brand new address gets.
    expect(nav.pushed).toEqual(["/check-email?email=taken%40example.test"]);
    expect(nav.pushed.join("")).not.toContain("exists=1");
    expect(host.textContent).not.toMatch(/already registered/i);
    // "We sent six digits" is true for them too: a code that signs them in.
    expect(auth.codes).toEqual([{ email: "taken@example.test", options: { shouldCreateUser: false } }]);
  });
});
