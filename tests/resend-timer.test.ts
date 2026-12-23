// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { askAgainWords, justSentWait, resendLabel, sendStepUpCode, type StepUpCodeAuth } from "@hypefy/core/step-up";
import { useCountdown } from "@/lib/useCountdown";

/**
 * "Despite after sending the code it says couldn't send, also resend should
 * have a timer" (23 Dec 2026). The auth server refuses a second email within
 * 30 seconds of the first. Every screen treated that as a failed send.
 */

const SOON = { code: "over_email_send_rate_limit", message: "For security purposes, you can only request this after 26 seconds." };
/** The whole project's hourly limit: the same code, and nothing was sent. */
const HOURLY = { code: "over_email_send_rate_limit", message: "email rate limit exceeded" };

const strip = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/^import[\s\S]*?;$/gm, "");
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const sender = (error: { message: string } | null): StepUpCodeAuth => ({
  signInWithOtp: async () => ({ error }),
  verifyOtp: async () => ({ error: null }),
});

describe("a refused send", () => {
  it("is only 'just sent' when the server says how long is left", () => {
    expect(justSentWait(SOON)).toBe(26);
    expect(justSentWait({ message: "you can only request this after 1 second" })).toBe(1);
    expect(justSentWait({ message: "you can only request this after 0 seconds" })).toBe(1);
    for (const e of [HOURLY, null, undefined, {}, { message: 5 }]) expect(justSentWait(e)).toBeNull();
  });

  it("just sent counts as sent, with the time that is left; anything else is a failure", async () => {
    expect(await sendStepUpCode(sender(SOON), "a@b.co")).toEqual({ ok: true, wait: 26 });
    expect(await sendStepUpCode(sender(null), "a@b.co")).toEqual({ ok: true, wait: 30 });
    expect(await sendStepUpCode(sender(HOURLY), "a@b.co")).toEqual({
      ok: false,
      error: "Couldn't send the code. Try again in a minute.",
    });
  });

  it("the words", () => {
    expect(resendLabel(28)).toBe("Send a new code in 0:28");
    expect(resendLabel(0)).toBe("Send a new code");
    expect(askAgainWords(1)).toBe("We emailed you a moment ago. Try again in 1 second.");
    expect(askAgainWords(9)).toMatch(/9 seconds\.$/);
  });
});

describe("the countdown", () => {
  let root: Root;
  let host: HTMLElement;
  let start: (s: number) => void;
  function Clock() {
    const [left, go] = useCountdown();
    start = go;
    return createElement("p", null, String(left));
  }
  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    host = document.createElement("div");
    root = createRoot(host);
    await act(async () => root.render(createElement(Clock)));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.useRealTimers();
  });
  const pass = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

  it("is the same code on the phone, whose own React this can't mount", () => {
    expect(strip(read("apps/mobile/src/auth/useCountdown.ts"))).toBe(strip(read("src/lib/useCountdown.ts")));
  });

  it("counts down to nothing, stops, and can start again", async () => {
    expect(host.textContent).toBe("0");
    await act(async () => start(3));
    expect(host.textContent).toBe("3");
    await pass(1000);
    expect(host.textContent).toBe("2");
    await pass(2100);
    expect(host.textContent).toBe("0");
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => start(5));
    expect(host.textContent).toBe("5");
  });

  it("is right after the page slept, when no ticks ran", async () => {
    await act(async () => start(30));
    vi.setSystemTime(Date.now() + 20_000);
    await pass(250);
    expect(host.textContent).toBe("10");
  });
});

describe("every screen that sends a code", () => {
  const files = (dir: string): string[] =>
    readdirSync(join(process.cwd(), dir), { withFileTypes: true }).flatMap((f) =>
      f.isDirectory() ? (f.name === "node_modules" ? [] : files(join(dir, f.name))) : /\.tsx$/.test(f.name) ? [join(dir, f.name)] : [],
    );
  const all = ["src/components", "src/app", "apps/mobile/app", "apps/mobile/src"].flatMap(files);
  const calling = (re: RegExp) => all.filter((f) => re.test(strip(read(f)))).sort();

  const SCREENS = [
    "apps/mobile/app/verify-2fa.tsx",
    "apps/mobile/src/settings/DeleteAccount.tsx",
    "apps/mobile/src/settings/EmailStepSetup.tsx",
    "apps/mobile/src/settings/StepUp.tsx",
    "src/components/auth/StepUpDialog.tsx",
    "src/components/auth/Verify2faCard.tsx",
    "src/components/settings/EmailStepSetup.tsx",
  ];

  it("is one of these", () => {
    expect(calling(/\b(sendStepUpCode|sendIdentityCode|startEmailStep)\(/)).toEqual(SCREENS);
    // These ask the auth server themselves, and read its refusal themselves.
    const direct = calling(/\.(signInWithOtp|resetPasswordForEmail|resend)\(/);
    expect(direct).toEqual([
      "apps/mobile/app/check-email.tsx",
      "apps/mobile/src/auth/AuthCard.tsx",
      "src/components/auth/AuthCard.tsx",
      "src/components/auth/CodeScreen.tsx",
    ]);
    for (const f of direct) {
      const code = strip(read(f));
      const sends = code.match(/\.(signInWithOtp|resetPasswordForEmail)\(/g)!.length;
      expect(code.match(/justSentWait\(/g), f).toHaveLength(sends);
    }
  });

  it.each(SCREENS)("%s counts down on the button, which is off until then", (f) => {
    const code = strip(read(f));
    const label = code.indexOf("{resendLabel(wait)}");
    expect(label).toBeGreaterThan(0);
    const button = code.slice(Math.max(...["<button", "<Pressable", "<TextLink"].map((tag) => code.lastIndexOf(tag, label))), label);
    expect(button).toMatch(/disabled=\{(busy \|\| )?wait > 0\}/);
    expect(code).toMatch(/startWait\((result|sent)\.wait\)/);
    expect(code).not.toContain("Send a new code");
  });
});
