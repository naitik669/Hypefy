import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  claimRememberedInvite,
  decideInvite,
  formatInviteCode,
  gateAnswer,
  inviteUrl,
  normaliseInviteCode,
  waitlistMessage,
} from "@/lib/invite-link";
import { isOpenPath } from "@/lib/invite-gate";

/**
 * Invite links (0234, 8 Dec 2026). The database rules are proved by
 * supabase/checks/0234_invite_links; these drive the web side.
 */

const CODE = "a1b2c3d4e5f6";

function deps(over: Partial<Parameters<typeof decideInvite>[1]> = {}) {
  return {
    allowed: vi.fn(async () => true),
    isOpen: vi.fn(async () => true),
    gateToken: vi.fn(async () => "token"),
    ...over,
  };
}

describe("normaliseInviteCode", () => {
  it("keeps a twelve-character code, lower-cased and trimmed", () => {
    expect(normaliseInviteCode(" A1B2C3D4E5F6 ")).toBe(CODE);
  });
  it("refuses anything else", () => {
    for (const bad of ["", "a1b2c3d4e5f", "a1b2c3d4e5f6a", "a1b2c3d4e5f!", "naitik", null, 42]) {
      expect(normaliseInviteCode(bad)).toBeNull();
    }
  });
});

describe("short codes (0236)", () => {
  it("reads a short code however it is typed", () => {
    for (const typed of ["7Q2KXV", "7q2-kxv", " 7Q2 KXV ", "7q2kxv"]) {
      expect(normaliseInviteCode(typed)).toBe("7Q2KXV");
    }
  });
  it("refuses symbols a short code never uses, and wrong lengths", () => {
    for (const bad of ["7Q2KX0", "7Q2KXO", "7Q2KX1", "7Q2KXI", "7Q2KX", "7Q2KXVV"]) {
      expect(normaliseInviteCode(bad)).toBeNull();
    }
  });
  it("still reads a twelve-character code from 0234, in lower case", () => {
    expect(normaliseInviteCode("A1B2-C3D4-E5F6")).toBe(CODE);
  });
  it("shows a short code as two halves, and an old one as it is", () => {
    expect(formatInviteCode("7Q2KXV")).toBe("7Q2-KXV");
    expect(formatInviteCode(CODE)).toBe(CODE);
  });
});

describe("the shared code, typed on a phone", () => {
  it("works in capitals or not, and still has to be the code", async () => {
    vi.stubEnv("APP_INVITE_CODE", "HypeTest");
    const { POST } = await import("@/app/api/gate/route");
    const send = (code: string) => POST(new Request("https://app.hypefy.chat/api/gate", { method: "POST", body: JSON.stringify({ code }) }));
    for (const typed of ["HypeTest", "Hypetest", " hypetest ", "HYPETEST"]) expect((await send(typed)).status, typed).toBe(200);
    expect((await send("hypetes")).status).toBe(401);
    vi.unstubAllEnvs();
  });
});

describe("gateAnswer: typing a code on the invite wall", () => {
  const shared = (t: string) => t === "beta-code";
  it("takes the shared code as before, without asking the database", async () => {
    const isOpen = vi.fn(async () => true);
    expect(await gateAnswer(" beta-code ", { isShared: shared, isOpen })).toEqual({ kind: "shared" });
    expect(isOpen).not.toHaveBeenCalled();
  });
  it("takes someone's own invite code, typed loosely, when it is open", async () => {
    const isOpen = vi.fn(async () => true);
    expect(await gateAnswer("7q2-kxv", { isShared: shared, isOpen })).toEqual({ kind: "invite", code: "7Q2KXV" });
    expect(isOpen).toHaveBeenCalledWith("7Q2KXV");
  });
  it("refuses a used-up invite code, and anything else", async () => {
    expect(await gateAnswer("7Q2KXV", { isShared: shared, isOpen: async () => false })).toEqual({ kind: "wrong" });
    const isOpen = vi.fn(async () => true);
    expect(await gateAnswer("hello", { isShared: shared, isOpen })).toEqual({ kind: "wrong" });
    expect(await gateAnswer(42, { isShared: shared, isOpen })).toEqual({ kind: "wrong" });
    expect(isOpen).not.toHaveBeenCalled();
  });
});

describe("decideInvite", () => {
  it("lets an open code in, with the gate token", async () => {
    const d = deps();
    expect(await decideInvite(CODE.toUpperCase(), d)).toEqual({ kind: "open", code: CODE, gateToken: "token" });
    expect(d.isOpen).toHaveBeenCalledWith(CODE);
  });

  it("sets no gate token when the wall is off", async () => {
    expect(await decideInvite(CODE, deps({ gateToken: async () => null }))).toEqual({
      kind: "open",
      code: CODE,
      gateToken: null,
    });
  });

  it("refuses a code the database says is closed", async () => {
    const d = deps({ isOpen: vi.fn(async () => false) });
    expect(await decideInvite(CODE, d)).toEqual({ kind: "closed" });
    expect(d.gateToken).not.toHaveBeenCalled();
  });

  it("never sends a code of the wrong shape to the database", async () => {
    const d = deps();
    expect(await decideInvite("naitik", d)).toEqual({ kind: "closed" });
    expect(d.isOpen).not.toHaveBeenCalled();
  });

  it("checks the rate limit before the code, right or wrong", async () => {
    for (const raw of [CODE, "naitik"]) {
      const d = deps({ allowed: vi.fn(async () => false) });
      expect(await decideInvite(raw, d)).toEqual({ kind: "slow-down" });
      expect(d.isOpen).not.toHaveBeenCalled();
    }
  });
});

describe("claimRememberedInvite", () => {
  function claimDeps(over: Partial<Parameters<typeof claimRememberedInvite>[0]> = {}) {
    return {
      read: vi.fn((): string | null => CODE),
      forget: vi.fn(),
      signedIn: vi.fn(async () => true),
      claim: vi.fn(async (_code: string) => ({ error: null as unknown })),
      ...over,
    };
  }

  it("claims the remembered code once signed in, then forgets it", async () => {
    const d = claimDeps();
    expect(await claimRememberedInvite(d)).toBe("claimed");
    expect(d.claim).toHaveBeenCalledWith(CODE);
    expect(d.forget).toHaveBeenCalledTimes(1);
  });

  it("waits, and keeps the code, while nobody is signed in", async () => {
    const d = claimDeps({ signedIn: vi.fn(async () => false) });
    expect(await claimRememberedInvite(d)).toBe("waiting");
    expect(d.claim).not.toHaveBeenCalled();
    expect(d.forget).not.toHaveBeenCalled();
  });

  it("keeps the code when the request fails, to try again later", async () => {
    const d = claimDeps({ claim: vi.fn(async () => ({ error: { message: "network" } })) });
    expect(await claimRememberedInvite(d)).toBe("failed");
    expect(d.forget).not.toHaveBeenCalled();
  });

  it("does nothing without a well-formed code", async () => {
    for (const read of [() => null, () => "naitik"]) {
      const d = claimDeps({ read: vi.fn(read) });
      expect(await claimRememberedInvite(d)).toBe("none");
      expect(d.signedIn).not.toHaveBeenCalled();
      expect(d.claim).not.toHaveBeenCalled();
    }
  });
});

describe("invite link plumbing", () => {
  it("opens /i/ past the invite wall, and only /i/", () => {
    expect(isOpenPath(`/i/${CODE}`)).toBe(true);
    expect(isOpenPath("/invite")).toBe(false);
    expect(isOpenPath("/settings/invite")).toBe(false);
  });

  it("builds the link and the waitlist words from the code", () => {
    expect(inviteUrl(CODE)).toBe(`https://app.hypefy.chat/i/${CODE}`);
    expect(waitlistMessage(CODE)).toContain(`https://app.hypefy.chat/i/${CODE}`);
  });

  it("the tracker claims through claim_invite with the cookie the route sets", () => {
    const strip = (s: string) =>
      s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    const tracker = strip(readFileSync("src/components/growth/ReferralTracker.tsx", "utf8"));
    const route = strip(readFileSync("src/app/i/[code]/join/route.ts", "utf8"));
    expect(tracker).toMatch(/claimRememberedInvite\(\{[\s\S]*readCookie\(INVITE_COOKIE\)/);
    expect(tracker).toMatch(/\.rpc\("claim_invite"[^)]*\{ p_code: code \}/);
    expect(route).toMatch(/res\.cookies\.set\(INVITE_COOKIE, decision\.code/);
  });
});
