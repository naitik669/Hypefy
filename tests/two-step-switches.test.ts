// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

/**
 * Settings → Security on the web, mounted and pressed: two-step verification
 * as switches that open their steps in place (23 Dec 2026, design A).
 */

const server = vi.hoisted(() => ({
  log: [] as string[],
  factors: [] as { id: string; factor_type: string; status: string }[],
  listFails: false,
  remaining: 0,
  rightCode: "123456",
  send: { ok: true, wait: 30 } as { ok: true; wait: number } | { ok: false; error: string },
  codesFail: false,
  email: false,
  /** Whether this session came from an emailed code. */
  proven: false,
}));
const stepUp = vi.hoisted(() => ({ ok: true, asked: [] as unknown[] }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, replace: (to: string) => void server.log.push(`go ${to}`), push: (to: string) => void server.log.push(`go ${to}`) }) }));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => (text: string) => void server.log.push(`toast ${text}`) }));
vi.mock("@/lib/saved-accounts", () => ({ removeSavedAccount: () => {} }));
vi.mock("@/components/auth/StepUpDialog", () => ({
  useStepUp: () => ({
    requireStepUp: async (o?: unknown) => {
      stepUp.asked.push(o ?? null);
      return stepUp.ok;
    },
    stepUpDialog: null,
  }),
}));
// Like the real one, it does not close itself: the page has to.
vi.mock("@/components/ui/ConfirmDialog", () => ({
  ConfirmDialog: (p: { open: boolean; title: string; onConfirm: () => void }) =>
    p.open ? createElement("button", { "data-confirm": p.title, onClick: p.onConfirm }, p.title) : null,
}));
vi.mock("@/lib/supabase/client", () => {
  const client = {
    auth: {
      getUser: async () => ({ data: { user: { email: "me@x.co" } }, error: null }),
      mfa: {
        listFactors: async () =>
          server.listFails ? { data: null, error: { message: "x" } } : { data: { all: server.factors }, error: null },
        enroll: async () => ({
          data: { id: "f1", totp: { qr_code: '<svg width="9" height="9"></svg>', secret: "SECRET" } },
          error: null,
        }),
        challengeAndVerify: async ({ code }: { code: string }) => {
          if (code !== server.rightCode) return { error: { message: "no" } };
          server.factors = [{ id: "f1", factor_type: "totp", status: "verified" }];
          return { error: null };
        },
        unenroll: async ({ factorId }: { factorId: string }) => {
          server.log.push(`unenroll ${factorId}`);
          server.factors = [];
          return { error: null };
        },
      },
    },
    rpc: async (fn: string) => {
      server.log.push(fn);
      if (fn === "email_step_on") return { data: server.email, error: null };
      if (fn === "mfa_recovery_codes_remaining") return { data: server.remaining, error: null };
      if (fn === "generate_mfa_recovery_codes")
        return server.codesFail ? { data: null, error: { message: "x" } } : { data: ["aaaaa-11111", "bbbbb-22222"], error: null };
      return { data: null, error: null };
    },
  };
  return { createClient: () => client };
});

vi.mock("@/lib/supabase/side", () => ({ createSideClient: () => ({}) }));
vi.mock("@hypefy/core/email-step", async (real) => ({
  ...(await real<typeof import("@hypefy/core/email-step")>()),
  startEmailStep: async (_db: unknown, _side: unknown, email: string) => (server.log.push(`code to ${email}`), server.send),
  finishEmailStep: async ({ code, hasAuthenticator }: { code: string; hasAuthenticator: boolean }) => {
    if (code !== server.rightCode) return "That code didn't match.";
    server.log.push(`email on, authenticator ${hasAuthenticator}`);
    return null;
  },
  stillIn: async () => server.proven,
}));

import { TwoStepSwitches } from "@/components/settings/TwoStepSwitches";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;

const settle = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
async function show(recoveryConfigured = true) {
  await act(async () => root.render(createElement(TwoStepSwitches, { userId: "me", recoveryConfigured })));
  await settle();
}
const flip = (name: string) => host.querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${name}"]`)!;
const lit = (name: string) => flip(name).getAttribute("aria-checked") === "true";
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === text);
async function press(el: HTMLElement | undefined | null) {
  expect(el).toBeTruthy();
  await act(async () => el!.click());
  await settle();
}
async function type(code: string, into = "[aria-label=\"Then type the 6 digits it shows\"]") {
  const input = host.querySelector<HTMLInputElement>(into)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, code);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const ON = () => {
  server.factors = [{ id: "f1", factor_type: "totp", status: "verified" }];
};

beforeEach(() => {
  Object.assign(server, { log: [], factors: [], listFails: false, remaining: 0, codesFail: false, email: false, proven: false, send: { ok: true, wait: 30 } });
  Object.assign(stepUp, { ok: true, asked: [] });
  Element.prototype.scrollIntoView = () => {};
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("turning the authenticator on", () => {
  it("opens the QR code under the switch, and Done goes straight on to the backup codes", async () => {
    await show();
    expect(lit("Authenticator app")).toBe(false);
    expect(flip("Backup codes").disabled).toBe(true);

    await press(flip("Authenticator app"));
    expect(lit("Authenticator app")).toBe(true);
    expect(host.querySelector("img")?.getAttribute("src")).toMatch(/^data:image\/svg\+xml,/);
    expect(button("Done")!.disabled).toBe(true);

    await type("123456");
    await press(button("Done"));
    expect(host.querySelector("img")).toBeNull();
    expect(host.textContent).toContain("aaaaa-11111");
    expect(lit("Backup codes")).toBe(true);

    await press(button("I've saved them"));
    expect(host.textContent).not.toContain("aaaaa-11111");
    expect(host.textContent).toContain("2 codes left");
    expect(lit("Authenticator app")).toBe(true);
  });

  it("a wrong code leaves it off, with the steps still open", async () => {
    await show();
    await press(flip("Authenticator app"));
    await type("999999");
    await press(button("Done"));
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/didn't match/);
    expect(server.log).not.toContain("generate_mfa_recovery_codes");
    expect(server.factors).toEqual([]);
  });

  it.each(["Cancel", "the switch"])("%s puts it back off", async (how) => {
    await show();
    await press(flip("Authenticator app"));
    await press(how === "Cancel" ? button("Cancel") : flip("Authenticator app"));
    expect(lit("Authenticator app")).toBe(false);
    expect(host.querySelector("img")).toBeNull();
  });

  it("if the codes can't be made it stays on and says there are none", async () => {
    server.codesFail = true;
    await show();
    await press(flip("Authenticator app"));
    await type("123456");
    await press(button("Done"));
    expect(lit("Authenticator app")).toBe(true);
    expect(lit("Backup codes")).toBe(false);
    expect(host.textContent).toContain("None saved");
  });

  it("cannot be turned on where a lost phone could not be recovered from", async () => {
    await show(false);
    expect(flip("Authenticator app").disabled).toBe(true);
  });
});

describe("turning things off", () => {
  it("the authenticator: asked, then confirmed afresh, then off with its codes", async () => {
    ON();
    server.remaining = 8;
    await show();
    await press(flip("Authenticator app"));
    expect(server.log).not.toContain("unenroll f1");
    await press(host.querySelector<HTMLElement>("[data-confirm]"));
    expect(host.querySelector("[data-confirm]")).toBeNull();
    expect(stepUp.asked).toEqual([{ maxAge: 0, backup: true }]);
    expect(server.log).toEqual(expect.arrayContaining(["unenroll f1", "clear_mfa_recovery_codes"]));
    expect(lit("Authenticator app")).toBe(false);
    expect(lit("Backup codes")).toBe(false);
  });

  it.each([
    ["Authenticator app", "unenroll f1"],
    ["Backup codes", "clear_mfa_recovery_codes"],
  ])("%s stays on when 'Confirm it's you' is not passed", async (name, call) => {
    ON();
    server.remaining = 8;
    stepUp.ok = false;
    await show();
    await press(flip(name));
    await press(host.querySelector<HTMLElement>("[data-confirm]"));
    expect(host.querySelector("[data-confirm]")).toBeNull();
    expect(stepUp.asked).toHaveLength(1);
    expect(server.log).not.toContain(call);
    expect(lit(name)).toBe(true);
  });

  it("backup codes alone: the authenticator stays on", async () => {
    ON();
    server.remaining = 8;
    await show();
    await press(flip("Backup codes"));
    await press(host.querySelector<HTMLElement>("[data-confirm]"));
    expect(host.querySelector("[data-confirm]")).toBeNull();
    expect(server.log).toContain("clear_mfa_recovery_codes");
    expect(lit("Backup codes")).toBe(false);
    expect(lit("Authenticator app")).toBe(true);
  });
});

describe("a new set of backup codes", () => {
  it.each([
    ["the switch", 0],
    ["Get new codes", 8],
  ])("%s asks who is looking first", async (how, remaining) => {
    ON();
    server.remaining = remaining as number;
    stepUp.ok = false;
    await show();
    const go = () => press(how === "the switch" ? flip("Backup codes") : button("Get new codes"));
    await go();
    expect(stepUp.asked).toHaveLength(1);
    expect(server.log).not.toContain("generate_mfa_recovery_codes");
    stepUp.ok = true;
    await go();
    expect(host.textContent).toContain("bbbbb-22222");
  });
});

describe("email codes", () => {
  it("turning it on emails a code, checks it, and goes on to the backup codes", async () => {
    await show();
    await press(flip("Email"));
    expect(host.textContent).toContain("We sent a code to me@x.co.");
    await type("999999", "[aria-label=\"Type the code from the email\"]");
    await press(button("Done"));
    expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/didn't match/);
    expect(server.log).not.toContain("generate_mfa_recovery_codes");
    await type("123456", "[aria-label=\"Type the code from the email\"]");
    await press(button("Done"));
    expect(server.log).toContain("email on, authenticator false");
    expect(host.textContent).toContain("aaaaa-11111");
    expect(lit("Email")).toBe(true);
    expect(lit("Authenticator app")).toBe(false);
  });

  it("beside an authenticator, it says so and keeps the codes already saved", async () => {
    ON();
    server.remaining = 8;
    await show();
    await press(flip("Email"));
    await type("123456", "[aria-label=\"Type the code from the email\"]");
    await press(button("Done"));
    expect(server.log).toContain("email on, authenticator true");
    expect(server.log).not.toContain("generate_mfa_recovery_codes");
    expect(lit("Email") && lit("Authenticator app")).toBe(true);
  });

  it("a code that did not go out is said, and can be asked for again at once", async () => {
    server.send = { ok: false, error: "Couldn't send the code." };
    await show();
    await press(flip("Email"));
    expect(host.textContent).toContain("The code didn't go out.");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Couldn't send the code.");
    server.send = { ok: true, wait: 24 };
    await press(button("Send a new code"));
    expect(host.textContent).toContain("We sent a code to me@x.co.");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(button("Send a new code in 0:24")!.hasAttribute("disabled")).toBe(true);
  });

  it("Cancel puts it back off", async () => {
    await show();
    await press(flip("Email"));
    await press(button("Cancel"));
    expect(lit("Email")).toBe(false);
    expect(host.querySelector("[aria-label=\"Type the code from the email\"]")).toBeNull();
  });

  it.each([true, false])("turning it off asks, then confirms who it is (passed: %s)", async (ok) => {
    server.email = true;
    server.remaining = 8;
    stepUp.ok = ok;
    await show();
    await press(flip("Email"));
    expect(stepUp.asked).toHaveLength(0);
    await press(host.querySelector<HTMLElement>("[data-confirm]"));
    expect(host.querySelector("[data-confirm]")).toBeNull();
    expect(stepUp.asked).toHaveLength(1);
    expect(server.log.includes("stop_email_step")).toBe(ok);
    expect(lit("Email")).toBe(!ok);
  });

  it("cannot be turned on where a lost inbox could not be recovered from", async () => {
    await show(false);
    expect(flip("Email").disabled).toBe(true);
  });

  it.each([true, false])("the authenticator goes, email stays (session from an emailed code: %s)", async (proven) => {
    ON();
    Object.assign(server, { email: true, remaining: 8, proven });
    await show();
    await press(flip("Authenticator app"));
    await press(host.querySelector<HTMLElement>("[data-confirm]"));
    expect(server.log).toContain("unenroll f1");
    expect(server.log).not.toContain("clear_mfa_recovery_codes");
    if (proven) expect(lit("Email")).toBe(true);
    // Not still in: the page leaves for the code screen, and says nothing here.
    expect(server.log.some((l) => l.startsWith("toast"))).toBe(proven);
  });
});

describe("what it will not pretend", () => {
  it("a check that failed shows no switch at all, and can be tried again", async () => {
    ON();
    server.listFails = true;
    await show();
    expect(host.querySelector('[role="switch"]')).toBeNull();
    server.listFails = false;
    await press(button("Try again"));
    expect(lit("Authenticator app")).toBe(true);
  });

  it("phone number says Soon and has nothing to press", async () => {
    await show();
    expect(host.querySelectorAll('[role="switch"]')).toHaveLength(3);
    expect(host.textContent!.match(/Soon/g)).toHaveLength(1);
  });
});
