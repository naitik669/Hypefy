import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  PASS_DAYS,
  PASS_KEY,
  checkInviteCode,
  hasPass,
  passedBefore,
  rememberPass,
  type PassStore,
} from "../apps/mobile/src/auth/gate";
import { wordDifferences } from "./helpers/screen-words";
import { GATE_MAX_AGE, isOpenPath } from "../src/lib/invite-gate";

/**
 * The invite wall on the phone (14 Dec 2026).
 *
 * The web's wall stands in front of /signin and /signup; the phone had none,
 * so anyone with the app could make an account. The code goes to the web's
 * own open /api/gate; the pass lasts the web's 30 days. Driven with a fake
 * fetch and a fake store.
 */

function memory(initial: Record<string, string> = {}) {
  const data = { ...initial };
  const store: PassStore = {
    get: async (k) => data[k] ?? null,
    set: async (k, v) => {
      data[k] = v;
    },
  };
  return { store, data };
}

const DAY = 24 * 60 * 60 * 1000;

describe("the pass", () => {
  it("is not asked for again of someone who signed up behind the wall", () => {
    expect(passedBefore({ app_metadata: { provider: "email" } })).toBe(true);
    // Google at sign-in starts an account for anybody.
    expect(passedBefore({ app_metadata: { provider: "google" } })).toBe(false);
    expect(passedBefore(null)).toBe(false);
    const wall = readFileSync("apps/mobile/src/auth/Gate.tsx", "utf8");
    expect(wall).toMatch(/pass = !unread && passedBefore\(data\.user\);\s*if \(pass\) await rememberPass\(store\);/);
  });

  it("lasts the web's thirty days", async () => {
    expect(PASS_DAYS * 24 * 60 * 60).toBe(GATE_MAX_AGE);
    const { store } = memory();
    await rememberPass(store, 1_000_000);
    expect(await hasPass(store, 1_000_000 + 29 * DAY)).toBe(true);
    expect(await hasPass(store, 1_000_000 + 30 * DAY)).toBe(false);
  });

  it("none, junk, or a time in the future is no pass", async () => {
    expect(await hasPass(memory().store)).toBe(false);
    expect(await hasPass(memory({ [PASS_KEY]: "soon" }).store)).toBe(false);
    expect(await hasPass(memory({ [PASS_KEY]: String(5 * DAY) }).store, 4 * DAY)).toBe(false);
  });

  it("a store that cannot be read shows the wall", async () => {
    const broken: PassStore = {
      get: () => Promise.reject(new Error("keystore")),
      set: () => Promise.resolve(),
    };
    expect(await hasPass(broken)).toBe(false);
  });
});

describe("checking a code", () => {
  function fetchFake(res: { ok: boolean; body?: unknown } | "throws") {
    const calls: { url: string; init: { method: string; headers: Record<string, string>; body: string } }[] = [];
    const fn = async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
      calls.push({ url, init });
      if (res === "throws") throw new Error("offline");
      return { ok: res.ok, json: async () => res.body ?? {} };
    };
    return { fn, calls };
  }

  it("posts the code as JSON to the web's /api/gate", async () => {
    const { fn, calls } = fetchFake({ ok: true, body: { ok: true } });
    expect(await checkInviteCode(fn, "https://app.hypefy.chat", "HYPE-24")).toEqual({ ok: true });
    expect(calls).toEqual([
      {
        url: "https://app.hypefy.chat/api/gate",
        init: {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: "HYPE-24" }),
        },
      },
    ]);
  });

  it("a refusal carries the server's words: wrong code, too many tries", async () => {
    expect(await checkInviteCode(fetchFake({ ok: false, body: { error: "We don't know that code. Check the spelling." } }).fn, "s", "x")).toEqual({
      ok: false,
      error: "We don't know that code. Check the spelling.",
    });
    const slow = await checkInviteCode(
      fetchFake({ ok: false, body: { error: "Too many tries. Wait a few minutes and try again." } }).fn,
      "s",
      "x",
    );
    expect(slow.ok === false && slow.error).toMatch(/Too many tries/);
  });

  it("a refusal with no words still says no, and a dropped connection says so", async () => {
    expect((await checkInviteCode(fetchFake({ ok: false }).fn, "s", "x")).ok).toBe(false);
    expect(await checkInviteCode(fetchFake("throws").fn, "s", "x")).toEqual({
      ok: false,
      error: "Check your connection and try again.",
    });
  });

  it("an empty code asks nothing", async () => {
    const { fn, calls } = fetchFake({ ok: true });
    expect((await checkInviteCode(fn, "s", "   ")).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("the endpoint it calls is one the web keeps open", () => {
    expect(isOpenPath("/api/gate")).toBe(true);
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

describe("the wall stands where the web's does", () => {
  it("in front of joining, and not of signing in", () => {
    const signup = body("apps/mobile/app/signup.tsx");
    expect(signup).toMatch(/<Gate>[^;]*<AuthCard mode="signup" \/>[^;]*<\/Gate>/);
    expect(signup.match(/return/g)).toHaveLength(1);
    expect(isOpenPath("/signup")).toBe(false);
    expect(isOpenPath("/setup-profile")).toBe(false);

    // A member is already in: a new phone must not ask them for a code.
    expect(isOpenPath("/signin")).toBe(true);
    expect(isOpenPath("/verify-2step")).toBe(true);
    expect(body("apps/mobile/app/signin.tsx")).not.toContain("Gate");
  });

  it("in front of setting up a profile, where a new Google account from sign-in lands", () => {
    expect(body("apps/mobile/app/setup-profile.tsx")).toMatch(
      /export default function \w+\(\) \{\s*return \(\s*<Gate>\s*<SetupProfile \/>\s*<\/Gate>\s*\);/,
    );
  });

  it("opens only on a pass or an accepted code, and remembers the code's pass", () => {
    const src = body("apps/mobile/src/auth/Gate.tsx");
    expect(src).toMatch(/if \(state === "open"\) return <>\{children\}<\/>;/);
    expect(src).toMatch(/setState\(pass \? "open" : "wall"\)/);
    expect(src).toMatch(
      /const result = await checkInviteCode\(fetch as never, siteOrigin\(\), code\);\s*if \(!result\.ok\) \{[\s\S]*?return;\s*\}\s*await rememberPass\(store\);[\s\S]*?setTimeout\(\(\) => setState\("open"\), WELCOME_MS\);/,
    );
  });

  it("says what the web's card says", () => {
    const diff = wordDifferences(["src/components/auth/GateCard.tsx"], ["apps/mobile/src/auth/Gate.tsx"]);
    expect(diff.shared).toBeGreaterThan(8);
    // The web's own request, and the invite links only it opens; the phone's words for a refusal are in gate.ts.
    expect(diff.web).toEqual(expect.arrayContaining(["Too many tries from here. Wait a few minutes, then open the link again."]));
    expect(diff.phone).toEqual([]);
  });
});
