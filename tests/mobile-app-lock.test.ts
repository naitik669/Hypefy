import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BAD_PIN, GRACE_MS, clearAppPin, createAppLock, hasAppPin, pinStep, setAppPin } from "../apps/mobile/src/applock/lock";

/** The web's app lock on the phone: a PIN set there did nothing here (24 Dec 2026). */

type Answer = { data: unknown; error: { message: string } | null };
const yes: Answer = { data: true, error: null };
const nope: Answer = { data: false, error: null };
const down: Answer = { data: null, error: { message: "Failed to fetch" } };

function setup(answers: { has?: Answer | (() => Answer); verify?: Answer } = {}) {
  let time = 0;
  const calls: [string, unknown][] = [];
  const client = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push([fn, args]);
      const a = fn === "has_lock_pin" ? (answers.has ?? yes) : (answers.verify ?? yes);
      return typeof a === "function" ? a() : a;
    },
  };
  const lock = createAppLock({ client: async () => client, now: () => time });
  return { lock, calls, client, answers, pass: (ms: number) => (time += ms) };
}

describe("when it locks", () => {
  it("as the app opens, for an account with a PIN, and not for one without", async () => {
    const h = setup();
    let told = 0;
    h.lock.subscribe(() => told++);
    await h.lock.signedIn("me");
    expect(h.lock.armed()).toBe(true);
    expect(told).toBe(1);
    expect(h.calls).toEqual([["has_lock_pin", { p_scope: "app" }]]);
    const none = setup({ has: nope });
    await none.lock.signedIn("me");
    expect(none.lock.armed()).toBe(false);
    none.lock.away();
    none.pass(GRACE_MS * 5);
    none.lock.back();
    expect(none.lock.armed()).toBe(false);
  });

  it("fails open when nobody can say, and asks again at the next event", async () => {
    let answer = down;
    const h = setup({ has: () => answer });
    await h.lock.signedIn("me");
    expect(h.lock.armed()).toBe(false);
    answer = yes;
    await h.lock.signedIn("me");
    expect(h.lock.armed()).toBe(true);
  });

  it("again after more than a minute away, not after a glance elsewhere", async () => {
    const h = setup();
    await h.lock.signedIn("me");
    expect(await h.lock.open("1234")).toBeNull();
    expect(h.lock.armed()).toBe(false);
    h.lock.away();
    h.pass(60_000);
    h.lock.back();
    expect(h.lock.armed()).toBe(false);
    h.lock.away();
    h.pass(30_000);
    // Told twice on the way out: the first is when it left.
    h.lock.away();
    h.pass(30_001);
    h.lock.back();
    expect(h.lock.armed()).toBe(true);
    expect(readFileSync("src/components/settings/AppLockGate.tsx", "utf8")).toMatch(/const GRACE_MS = 60_000;/);
  });

  it("does not lock again as the session's tokens rotate", async () => {
    const h = setup();
    await h.lock.signedIn("me");
    await h.lock.open("1234");
    await h.lock.signedIn("me");
    expect(h.lock.armed()).toBe(false);
  });

  it("asks about each account, and lets go when signed out", async () => {
    const h = setup();
    await h.lock.signedIn("me");
    await h.lock.open("1234");
    await h.lock.signedIn("alt");
    expect(h.lock.armed()).toBe(true);
    await h.lock.signedIn(null);
    expect(h.lock.armed()).toBe(false);
  });

  it("an answer about the account you left does not lock the one you are on", async () => {
    let release: (a: Answer) => void = () => {};
    let first = true;
    const lock = createAppLock({
      client: async () => ({
        rpc: () => {
          // Nothing known about the second, so only whose answer it was can stop the first's.
          if (!first) return Promise.resolve(down);
          first = false;
          return new Promise<Answer>((r) => (release = r));
        },
      }),
      now: () => 0,
    });
    const slow = lock.signedIn("me");
    await Promise.resolve();
    await lock.signedIn("alt");
    release(yes);
    await slow;
    expect(lock.armed()).toBe(false);
  });
});

describe("the PIN", () => {
  it("a wrong one, a limit and a dropped line keep it shut, in words", async () => {
    const h = setup();
    await h.lock.signedIn("me");
    h.answers.verify = nope;
    expect(await h.lock.open("0000")).toBe("Wrong PIN");
    h.answers.verify = { data: null, error: { message: "Too many attempts. Try again later." } };
    expect(await h.lock.open("0000")).toBe("Too many attempts. Try again later.");
    h.answers.verify = down;
    expect(await h.lock.open("0000")).toBe("Couldn't check that. Try again.");
    expect(h.lock.armed()).toBe(true);
    expect(h.calls.at(-1)).toEqual(["verify_lock_pin", { p_scope: "app", p_pin: "0000" }]);
  });

  it("setting one from inside does not shut you out, and is asked for after a minute away", async () => {
    const h = setup({ has: nope });
    await h.lock.signedIn("me");
    h.lock.changed(true);
    expect(h.lock.armed()).toBe(false);
    h.lock.away();
    h.pass(GRACE_MS + 1);
    h.lock.back();
    expect(h.lock.armed()).toBe(true);
  });

  it("is typed twice to set, and once to turn off", () => {
    expect(pinStep("set", "", "123")).toEqual({ step: "set", first: "", error: BAD_PIN });
    expect(pinStep("set", "", "1234")).toEqual({ step: "confirm", first: "1234" });
    expect(pinStep("confirm", "1234", "1235")).toEqual({ step: "set", first: "", error: "Those didn't match. Start again." });
    expect(pinStep("confirm", "1234", "1234").write).toBe("set");
    expect(pinStep("remove", "", "1234").write).toBe("clear");
    expect(pinStep("remove", "", "1234567").error).toBe(BAD_PIN);
  });

  it("is written through the app scope, and a refusal is said", async () => {
    const h = setup();
    expect(await setAppPin(h.client, "1234")).toBeNull();
    expect(await clearAppPin(h.client, "1234")).toBeNull();
    expect(h.calls).toEqual([
      ["set_lock_pin", { p_scope: "app", p_pin: "1234" }],
      ["clear_lock_pin", { p_scope: "app", p_current_pin: "1234" }],
    ]);
    h.answers.verify = { data: null, error: { message: "Incorrect PIN" } };
    expect(await clearAppPin(h.client, "9999")).toBe("Incorrect PIN");
    h.answers.has = down;
    expect(await hasAppPin(h.client)).toBe(false);
  });
});

describe("where it is", () => {
  const strip = (p: string) => readFileSync(p, "utf8").replace(/\{?\/\*[\s\S]*?\*\/\}?/g, "").replace(/^\s*\/\/.*$/gm, "").replace(/^import .*$/gm, "");
  it("over the whole app, above any open sheet, and in Privacy", () => {
    const root = strip("apps/mobile/app/_layout.tsx");
    expect(root).toMatch(/<PeekHost \/>\s*<AppLockGate \/>/);
    const gate = strip("apps/mobile/src/applock/AppLockGate.tsx");
    expect(gate).toMatch(/if \(!armed\) return null;\s*return \(\s*<Modal visible/);
    expect(gate).toMatch(/if \(state === "active"\) appLock\.back\(\);\s*else if \(state === "background"\) appLock\.away\(\);/);
    expect(strip("apps/mobile/app/settings/privacy.tsx")).toMatch(/<AppLockCard say=\{say\} \/>[\s\S]*<ChatLockCard/);
    expect(strip("apps/mobile/src/applock/AppLockCard.tsx")).toMatch(/appLock\.changed\(on\);\s*setHas\(on\);/);
  });
});
