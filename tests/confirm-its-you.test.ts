// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { cleanCode, codeBoxes } from "@hypefy/core/signup-flow";

/** The "Confirm it's you" pop-up, mounted, and the glass boxes a code is typed into. */

const server = vi.hoisted(() => ({
  factors: [] as { id: string; factor_type: string; status: string }[],
  providers: ["email"],
  person: null as { name: string; avatarUrl: null; avatarHue: number; bannerUrl: string | null } | null,
  spent: [] as string[],
  verified: [] as string[],
}));

vi.mock("@/lib/supabase/side", () => ({ createSideClient: () => ({ auth: {} }) }));
vi.mock("@/lib/supabase/client", () => {
  const client = {
    auth: {
      getUser: async () => ({
        data: { user: { id: "me", email: "maya@x.co", identities: server.providers.map((provider) => ({ provider })) } },
      }),
      mfa: {
        listFactors: async () => ({ data: { all: server.factors } }),
        challengeAndVerify: async ({ code }: { code: string }) => {
          server.verified.push(code);
          return { error: code === "123456" ? null : { message: "no" } };
        },
      },
    },
  };
  return { createClient: () => client };
});
vi.mock("@hypefy/core/sign-in-person", () => ({ readSignInPerson: async () => server.person }));
vi.mock("@hypefy/core/step-up", async (real) => ({
  ...(await real<typeof import("@hypefy/core/step-up")>()),
  sendStepUpCode: async () => ({ ok: true, wait: 30 }),
}));

import { useStepUp } from "@/components/auth/StepUpDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const totp = { id: "f1", factor_type: "totp", status: "verified" };
let host: HTMLDivElement;
let root: Root;
let answer: boolean | undefined;
let ask: (o?: { backup?: boolean }) => Promise<boolean>;

const settle = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
const card = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const button = (text: string) => [...card().querySelectorAll("button")].find((b) => b.textContent === text || b.getAttribute("aria-label") === text);
const boxes = () => [...card().querySelectorAll<HTMLElement>("[data-code-box]")];

function Page() {
  const { requireStepUp, stepUpDialog } = useStepUp();
  useEffect(() => void (ask = requireStepUp), [requireStepUp]);
  return stepUpDialog;
}
async function open(opts?: { backup?: boolean }) {
  await act(async () => void ask(opts).then((ok) => (answer = ok)));
  await settle();
}
async function type(text: string) {
  const input = card().querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return input;
}

beforeEach(async () => {
  Object.assign(server, { factors: [totp], providers: ["email"], person: null, spent: [], verified: [] });
  answer = undefined;
  sessionStorage.clear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(createElement(Page)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("Confirm it's you", () => {
  it("is their own profile: banner behind, name in the question", async () => {
    server.person = { name: "Maya", avatarUrl: null, avatarHue: 90, bannerUrl: "https://x.co/b.jpg" };
    await open();
    expect(card().querySelector("h2")!.textContent).toBe("Is that you, Maya?");
    expect(card().querySelector('img[src="https://x.co/b.jpg"]')).toBeTruthy();
  });

  it("still works when the profile can't be read", async () => {
    await open();
    expect(card().querySelector("h2")!.textContent).toBe("Confirm it's you");
    expect(card().querySelector("img")).toBeNull();
    expect(boxes()).toHaveLength(6);
  });

  it("an emailed code gets eight boxes, and says where it went", async () => {
    server.factors = [];
    server.providers = ["google"];
    await open();
    expect(boxes()).toHaveLength(8);
    expect(button("Use a backup code")).toBeUndefined();
    expect(card().textContent).toContain("We sent a code to maya@x.co.");
    expect(button("New code in 30 s") ?? [...card().querySelectorAll("button")].find((b) => b.disabled && /30/.test(b.textContent!))).toBeTruthy();
  });

  it("an account with only a password is asked for that, hidden", async () => {
    server.factors = [];
    await open();
    expect(boxes()).toHaveLength(0);
    expect(card().querySelector("input")!.type).toBe("password");
  });

  it("Enter in the boxes confirms", async () => {
    await open();
    const input = await type("123456");
    await act(async () => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await settle();
    expect(server.verified).toEqual(["123456"]);
    expect(answer).toBe(true);
    expect(card()).toBeNull();
  });

  it("a wrong code is said beside the boxes, and nothing goes through", async () => {
    await open();
    await type("999999");
    await act(async () => button("Confirm")!.click());
    await settle();
    expect(card().querySelector('[role="alert"]')).toBeTruthy();
    expect(answer).toBeUndefined();
  });

  it("offers a backup code only where one will do", async () => {
    await open();
    expect(button("Use a backup code")).toBeUndefined();
    await act(async () => button("Cancel")!.click());
    expect(answer).toBe(false);
    await open({ backup: true });
    await act(async () => button("Use a backup code")!.click());
    expect(boxes()).toHaveLength(0);
    expect(card().querySelector("label")!.textContent).toBe("Backup code");
  });
});

describe("the boxes", () => {
  it("six for an app, eight for an email, and no more digits than an app's six", () => {
    expect(codeBoxes("", 6)).toHaveLength(6);
    expect(codeBoxes("")).toHaveLength(8);
    expect(cleanCode("1234 5678", 6)).toBe("123456");
    expect(cleanCode("1234 5678")).toBe("12345678");
  });

  // Which screen asks for which: the phone's cannot be mounted here.
  const strip = (p: string) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$|^import .*$/gm, "");
  it.each([
    ["src/components/settings/TwoStepSwitches.tsx", "Then type the 6 digits it shows", 6],
    ["apps/mobile/app/settings/security.tsx", "Then type the 6 digits it shows", 6],
    ["src/components/settings/EmailStepSetup.tsx", "Type the code from the email", 8],
    ["apps/mobile/src/settings/EmailStepSetup.tsx", "Type the code from the email", 8],
  ])("%s", (file, label, count) => {
    const tags = strip(file).match(/<CodeBoxes[\s\S]*?\/>/g)!;
    expect(tags).toHaveLength(1);
    expect(tags[0]).toContain(`label="${label}"`);
    expect(tags[0].match(/boxes=\{(\d)\}/)?.[1] ?? "8").toBe(String(count));
  });
  it.each([
    "src/components/auth/StepUpDialog.tsx",
    "src/components/auth/Verify2faCard.tsx",
    "apps/mobile/src/settings/StepUp.tsx",
    "apps/mobile/app/verify-2fa.tsx",
  ])("%s goes by the way in", (file) => {
    const tag = strip(file).match(/<CodeBoxes[\s\S]*?\/>/)![0];
    expect(tag).toMatch(/boxes=\{mode === "(totp"\s*\? 6 : 8|email"\s*\? 8 : 6)\}/);
  });

  // Android shows no "Paste" on a field whose caret is hidden or that is itself invisible.
  it("the phone's field can be pasted into", () => {
    const boxes = strip("apps/mobile/src/auth/flow/CodeBoxes.tsx");
    expect(boxes).not.toContain("caretHidden");
    expect(boxes).not.toMatch(/opacity/);
  });
});
