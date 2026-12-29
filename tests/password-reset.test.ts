// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { needsAuthenticator, readRecoveryLink, sendResetLink } from "@hypefy/core/password-reset";
import { isOpenPath } from "@/lib/invite-gate";

/**
 * Forgot password (audit, 24 Dec 2026). A link only worked in the browser that
 * asked for it, never from the phone app; an account with an authenticator had
 * nowhere to type its code; and a new browser met "Invite only" afterwards.
 */

const HASH = "#access_token=AAA&expires_in=3600&refresh_token=RRR&token_type=bearer&type=recovery";

const live = vi.hoisted(() => ({
  calls: [] as unknown[],
  here: null as { user: { id: string; email: string } } | null,
  setSessionError: null as { message: string } | null,
  updates: [] as ({ code?: string; message: string } | null)[],
  codeError: null as { message: string } | null,
  factors: [] as { id: string; factor_type: string; status: string }[],
  member: { data: { user: null as { id: string } | null }, error: null as unknown },
  completed: true,
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: (to: string) => live.calls.push(["push", to]), refresh() {} }) }));
vi.mock("@/lib/e2ee/vault", () => ({ afterPasswordReset: async () => "none" }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { profile_completed: live.completed }, error: null }) }) }),
    }),
    auth: {
      getUser: async () => live.member,
      exchangeCodeForSession: async (code: string) => ({ error: code === "good" ? null : { message: "no verifier" } }),
    },
  }),
}));
vi.mock("@/lib/supabase/client", () => {
  const client = {
    auth: {
      getSession: async () => ({ data: { session: live.here }, error: null }),
      getUser: async () => ({ data: { user: live.here?.user ?? null } }),
      setSession: async (tokens: unknown) => {
        live.calls.push(["session", tokens]);
        return live.setSessionError
          ? { data: { session: null }, error: live.setSessionError }
          : { data: { session: { user: { id: "u1", email: "maya@example.test" } } }, error: null };
      },
      updateUser: async (change: unknown) => {
        live.calls.push(["update", change]);
        return { error: live.updates.shift() ?? null };
      },
      mfa: {
        listFactors: async () => ({ data: { all: live.factors }, error: null }),
        challengeAndVerify: async (args: unknown) => {
          live.calls.push(["verify", args]);
          return { error: live.codeError };
        },
      },
    },
  };
  return { createClient: () => client };
});

describe("asking for the link", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("leaves no half of the key behind, so the link opens on any device", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.example.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", async (url: unknown, init: { body: string }) => {
      sent.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    });
    const { createSideClient } = await import("@/lib/supabase/side");
    expect(await sendResetLink(createSideClient().auth, "https://site.test", "maya@example.test")).toBeNull();
    vi.unstubAllGlobals();
    expect(sent).toHaveLength(1);
    expect(decodeURIComponent(sent[0].url)).toContain(
      "/auth/v1/recover?redirect_to=https://site.test/auth/callback?next=/reset-password",
    );
    expect(sent[0].body.email).toBe("maya@example.test");
    expect(sent[0].body.code_challenge ?? null).toBeNull();
  });

  it("says what went wrong", async () => {
    const asks = (error: { message?: string } | null) => ({ resetPasswordForEmail: async () => ({ error }) });
    expect(await sendResetLink(asks({ message: "you can only request this after 42 seconds" }), "", "a@b.c")).toBe(
      "We emailed you a moment ago. Try again in 42 seconds.",
    );
    expect(await sendResetLink(asks({ message: "Email address is invalid" }), "", "a@b.c")).toBe("Email address is invalid");
    const down = { resetPasswordForEmail: async () => Promise.reject(new Error("x")) };
    expect(await sendResetLink(down, "", "a@b.c")).toMatch(/^Couldn't reach Hypefy/);
  });

  it("both clients ask with the client that keeps nothing", () => {
    const strip = (p: string) =>
      readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1").replace(/^import .*$/gm, "");
    expect(strip("src/components/auth/AuthCard.tsx")).toMatch(/await sendResetLink\(createSideClient\(\)\.auth, window\.location\.origin, address\)/);
    expect(strip("apps/mobile/src/auth/AuthCard.tsx")).toMatch(/await sendResetLink\(createSideClient\(\)\.auth, siteOrigin\(\), address\)/);
    for (const p of ["src/components/auth/AuthCard.tsx", "apps/mobile/src/auth/AuthCard.tsx"]) {
      expect(strip(p)).not.toContain("resetPasswordForEmail");
    }
    expect(strip("apps/mobile/src/auth/side.ts")).toContain('flowType: "implicit"');
  });
});

describe("reading the link", () => {
  it("takes a recovery session and nothing else", () => {
    expect(readRecoveryLink(HASH)).toEqual({ kind: "tokens", access_token: "AAA", refresh_token: "RRR" });
    expect(readRecoveryLink(HASH.replace("type=recovery", "type=magiclink"))).toEqual({ kind: "none" });
    expect(readRecoveryLink("#type=recovery&access_token=AAA")).toEqual({ kind: "none" });
    expect(readRecoveryLink("")).toEqual({ kind: "none" });
    expect(readRecoveryLink("#error=access_denied&error_code=otp_expired")).toEqual({ kind: "refused" });
  });
  it("knows the refusal an authenticator causes", () => {
    expect(needsAuthenticator({ code: "insufficient_aal", message: "x" })).toBe(true);
    expect(needsAuthenticator({ message: "AAL2 session is required to update email or password when MFA is enabled." })).toBe(true);
    expect(needsAuthenticator({ code: "weak_password", message: "Too short" })).toBe(false);
    expect(needsAuthenticator(null)).toBe(false);
  });
});

describe("the callback", () => {
  const go = async (query: string) => {
    const { GET } = await import("@/app/auth/callback/route");
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET(new Request(`https://site.test/auth/callback${query}`));
    quiet.mockRestore();
    return res.headers.get("location")!.replace("https://site.test", "");
  };
  it("sends a reset link on to its page, and says when it was refused", async () => {
    expect(await go("?next=/reset-password")).toBe("/reset-password");
    expect(await go("?next=/reset-password&code=good")).toBe("/reset-password");
    expect(await go("?next=/reset-password&code=elsewhere")).toBe("/reset-password?link=refused");
    expect(await go("?next=/reset-password&error=access_denied")).toBe("/reset-password?link=refused");
  });
  it("still sends everything else that fails to sign in", async () => {
    expect(await go("")).toBe("/signin?error=auth_failed");
    expect(await go("?next=/home&code=elsewhere")).toBe("/signin?error=auth_failed");
  });
});

describe("a member on a browser without the invite code", () => {
  const ask = async () => (await import("@/app/api/gate/member/route")).POST();
  beforeEach(() => vi.stubEnv("APP_INVITE_CODE", "THECODE"));
  afterEach(() => vi.unstubAllEnvs());

  it("is let past the wall, and only when signed in", async () => {
    expect(isOpenPath("/api/gate/member")).toBe(true);
    live.member = { data: { user: null }, error: null };
    const no = await ask();
    expect(no.status).toBe(401);
    expect(no.headers.get("set-cookie")).toBeNull();
    live.member = { data: { user: { id: "u1" } }, error: { message: "bad" } };
    expect((await ask()).status).toBe(401);
    live.member = { data: { user: { id: "u1" } }, error: null };
    const yes = await ask();
    const cookie = /hypefy_invite=([0-9a-f]+)/.exec(yes.headers.get("set-cookie") ?? "")?.[1];
    const { hasValidGateCookie } = await import("@/lib/invite-gate");
    expect(await hasValidGateCookie(cookie)).toBe(true);
    expect(yes.headers.get("set-cookie")).toMatch(/HttpOnly/i);
  });

  it("does not let in a Google account that has not finished joining", async () => {
    const google = { id: "u2", app_metadata: { provider: "google" } };
    live.member = { data: { user: google as never }, error: null };
    live.completed = false;
    const no = await ask();
    expect(no.status).toBe(403);
    expect(no.headers.get("set-cookie")).toBeNull();
    live.completed = true;
    expect((await ask()).headers.get("set-cookie")).toContain("hypefy_invite=");
  });
});

describe("the new password page", () => {
  let root: Root;
  let host: HTMLDivElement;
  const posted: string[] = [];
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    Object.assign(live, { here: null, setSessionError: null, updates: [], codeError: null, factors: [] });
    live.calls.length = 0;
    posted.length = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      posted.push(url);
      return { ok: true };
    });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });
  async function open(at: string) {
    window.history.replaceState(null, "", at);
    const { ResetPasswordCard } = await import("@/components/auth/ResetPasswordCard");
    await act(async () => root.render(createElement(ResetPasswordCard)));
  }
  async function type(input: Element, value: string) {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  async function newPassword() {
    for (const i of host.querySelectorAll('input[type="password"]')) await type(i, "brand-new-1");
    await submit();
  }
  const submit = () => act(async () => (host.querySelector('button[type="submit"]') as HTMLButtonElement).click());

  it("signs in from the link, says whose it is, and wipes the key from the address", async () => {
    await open(`/reset-password${HASH}`);
    expect(live.calls).toEqual([["session", { access_token: "AAA", refresh_token: "RRR" }]]);
    expect(host.textContent).toContain("For maya@example.test");
    expect(window.location.href).not.toContain("AAA");
    expect(posted).toEqual(["/api/gate/member"]);
    await newPassword();
    expect(live.calls.at(-1)).toEqual(["update", { password: "brand-new-1" }]);
    expect(host.textContent).toContain("Password updated");
  });

  it.each(["/reset-password?link=refused", "/reset-password#error=access_denied"])(
    "a refused link does not offer to change the password of whoever is signed in: %s",
    async (at) => {
      live.here = { user: { id: "u2", email: "someone@example.test" } };
      await open(at);
      expect(host.textContent).toContain("Link expired");
      expect(host.querySelector("input")).toBeNull();
      expect(posted).toEqual([]);
    },
  );

  it("does not fall back on whoever is signed in when the link's session is dead", async () => {
    live.here = { user: { id: "u2", email: "someone@example.test" } };
    live.setSessionError = { message: "Invalid Refresh Token" };
    await open(`/reset-password${HASH}`);
    expect(host.textContent).toContain("Link expired");
  });

  const REFUSED = { code: "insufficient_aal", message: "AAL2 session is required" };
  const APP = { id: "f1", factor_type: "totp", status: "verified" };

  it("asks for the authenticator's code, then saves the password already typed", async () => {
    live.updates = [REFUSED];
    live.factors = [{ id: "old", factor_type: "totp", status: "unverified" }, APP];
    await open(`/reset-password${HASH}`);
    await newPassword();
    expect(host.textContent).not.toContain("AAL2");
    expect(host.textContent).toContain("Open your authenticator app");
    live.calls.length = 0;
    await type(host.querySelector('input[aria-label="Code from your app"]')!, "123456");
    await submit();
    expect(live.calls).toEqual([
      ["verify", { factorId: "f1", code: "123456" }],
      ["update", { password: "brand-new-1" }],
    ]);
    expect(host.textContent).toContain("Password updated");
  });

  it("a wrong code changes nothing and can be typed again", async () => {
    live.updates = [REFUSED];
    live.factors = [APP];
    live.codeError = { message: "Invalid TOTP code entered" };
    await open(`/reset-password${HASH}`);
    await newPassword();
    live.calls.length = 0;
    await type(host.querySelector('input[aria-label="Code from your app"]')!, "000000");
    await submit();
    expect(live.calls.map((c) => (c as string[])[0])).toEqual(["verify"]);
    expect(host.textContent).toContain("That code didn't match.");
    expect((host.querySelector('input[aria-label="Code from your app"]') as HTMLInputElement).value).toBe("");
  });

  it("goes back to the password when it is the password that was refused", async () => {
    live.updates = [REFUSED, { code: "same_password", message: "New password should be different." }];
    live.factors = [APP];
    await open(`/reset-password${HASH}`);
    await newPassword();
    await type(host.querySelector('input[aria-label="Code from your app"]')!, "123456");
    await submit();
    expect(host.textContent).toContain("New password should be different.");
    expect(host.querySelectorAll('input[type="password"]')).toHaveLength(2);
  });
});
