import { SETTINGS_ROWS } from "../apps/mobile/src/settings/rows";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import {
  DELETE_ACCOUNT_PATH,
  bearerToken,
  confirmWord,
  deleteErrorMessage,
  isArmed,
  requestAccountDeletion,
  type DeleteTransport,
} from "@hypefy/core/account-delete";
import {
  confirmIdentity,
  deleteMyAccount,
  sendIdentityCode,
  stepUpFor,
  type DeleteAuth,
} from "../apps/mobile/src/settings/delete";
import { LEGAL_LINKS } from "../apps/mobile/src/settings/links";
import { isOpenPath } from "@/lib/invite-gate";
import type { ProofSide } from "@hypefy/core/session-proofs";

/**
 * The phone's Settings, and the reason it was built: Google Play requires
 * an app that creates accounts to let them be deleted from inside it.
 *
 * Driven wherever it can be. The rule, the request, the step-up, the route
 * and the gate are all called; only the screens' wiring, which needs a
 * device, is read — with comments and imports stripped first, because both
 * have stood in for code in this repository before.
 */

function read(path: string): string {
  return readFileSync(path, "utf8");
}

/** Comments and imports gone. */
function body(path: string): string {
  return read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

// ─── the shared rule ────────────────────────────────────────────────────────

describe("one rule for arming deletion, both clients", () => {
  it("the word is the username, or 'delete' without one", () => {
    expect(confirmWord("maya")).toBe("maya");
    expect(confirmWord(null)).toBe("delete");
    expect(confirmWord("  ")).toBe("delete");
  });

  it("arms on the word, ignoring case and outer spaces, and on nothing else", () => {
    expect(isArmed(" MAYA ", "maya")).toBe(true);
    expect(isArmed("may", "maya")).toBe(false);
    expect(isArmed("delete", "maya")).toBe(false);
    expect(isArmed("Delete", null)).toBe(true);
    expect(isArmed("", null)).toBe(false);
  });

  it("the web's Danger zone calls the shared rule and the shared request", () => {
    const web = body("src/components/settings/DeleteAccount.tsx");
    expect(web).toMatch(/const armed = isArmed\(typed, username\)/);
    expect(web).toMatch(/await requestAccountDeletion\(\{ site: ""/);
    // And no longer keeps a fetch of its own beside it.
    expect(web).not.toMatch(/fetch\("\/api\/account\/delete"/);
  });
});

describe("the request", () => {
  function transport(res: { ok: boolean; status: number; json?: unknown } | Error) {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const t: DeleteTransport = async (url, init) => {
      calls.push({ url, headers: init.headers });
      if (res instanceof Error) throw res;
      return { ok: res.ok, status: res.status, json: async () => res.json ?? null };
    };
    return { t, calls };
  }

  it("posts to the route on the given site, with the token when there is one", async () => {
    const { t, calls } = transport({ ok: true, status: 200 });
    expect(await requestAccountDeletion({ site: "https://x.test", accessToken: "tok", transport: t })).toEqual({ ok: true });
    expect(calls).toEqual([{ url: `https://x.test${DELETE_ACCOUNT_PATH}`, headers: { Authorization: "Bearer tok" } }]);
  });

  it("sends no Authorization at all on the web, where the cookie is the credential", async () => {
    const { t, calls } = transport({ ok: true, status: 200 });
    await requestAccountDeletion({ site: "", transport: t });
    expect(calls[0].url).toBe("/api/account/delete");
    expect(calls[0].headers).toEqual({});
  });

  it("says what the route said, and translates its two machine words", async () => {
    const files = "Couldn't remove your photos and videos. Nothing else was deleted. Try again.";
    const cases: [number, unknown, RegExp][] = [
      [500, { error: files }, /Nothing else was deleted/],
      [403, { error: "mfa_required" }, /authenticator code/],
      [401, { error: "unauthorized" }, /signed out/],
      [401, null, /signed out/],
      [500, null, /^Deletion failed\. Try again\.$/],
    ];
    for (const [status, json, want] of cases) {
      const { t } = transport({ ok: false, status, json });
      const r = await requestAccountDeletion({ site: "", transport: t });
      expect(r.ok).toBe(false);
      expect(r.ok ? "" : r.error).toMatch(want);
      expect(deleteErrorMessage(status, json)).toMatch(want);
    }
  });

  it("a dropped connection is a failure that says so, not a throw", async () => {
    const { t } = transport(new Error("offline"));
    const r = await requestAccountDeletion({ site: "", transport: t });
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/Couldn't reach Hypefy/) });
  });
});

describe("reading the bearer header", () => {
  it("takes exactly a bearer token, and nothing that only resembles one", () => {
    expect(bearerToken("Bearer abc.def.ghi")).toBe("abc.def.ghi");
    expect(bearerToken("bearer abc")).toBe("abc");
    expect(bearerToken(null)).toBeNull();
    expect(bearerToken("")).toBeNull();
    expect(bearerToken("Basic abc")).toBeNull();
    expect(bearerToken("Bearer")).toBeNull();
    expect(bearerToken("Bearer a b")).toBeNull();
  });
});

// ─── the phone's flow ───────────────────────────────────────────────────────

function fakeAuth(opts: {
  factors?: { id: string; factor_type: string; status: string }[];
  verifyError?: unknown;
  passwordError?: unknown;
  token?: string | null;
  /** Sign-in methods; a password account unless a test says otherwise. */
  identities?: { provider: string }[];
  otpError?: unknown;
  vouchError?: unknown;
}) {
  const log: string[] = [];
  const auth: DeleteAuth = {
    mfa: {
      listFactors: async () => ({ data: { all: opts.factors ?? [] } }),
      challengeAndVerify: async ({ factorId, code }) => {
        log.push(`verify ${factorId} ${code}`);
        return { error: opts.verifyError ?? null };
      },
    },
    getUser: async () => ({
      data: { user: { email: "maya@example.com", identities: opts.identities ?? [{ provider: "email" }] } },
    }),
    getSession: async () => {
      log.push("session");
      return { data: { session: opts.token === null ? null : { access_token: opts.token ?? "fresh" } } };
    },
    signOut: async ({ scope }) => {
      log.push(`signout ${scope}`);
    },
  };
  /** Where a password or an emailed code is typed. */
  const side: ProofSide = {
    auth: {
      signInWithOtp: async ({ email, options }) => {
        log.push(`otp ${email} create=${options.shouldCreateUser}`);
        return { error: (opts.otpError as { message?: string } | null) ?? null };
      },
      verifyOtp: async ({ email, token, type }) => {
        log.push(`verifyotp ${email} ${token} ${type}`);
        return { error: (opts.otpError as { message?: string } | null) ?? null };
      },
      signInWithPassword: async ({ email, password }) => {
        log.push(`password ${email} ${password}`);
        return { error: opts.passwordError ?? null };
      },
    },
    rpc: async (fn, args) => {
      log.push(`side ${fn} ${JSON.stringify(args)}`);
      return { data: null, error: opts.vouchError ?? null };
    },
  };
  const db = {
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      log.push(`${fn} ${JSON.stringify(args)}`);
      return { data: true, error: null };
    },
  };
  return { auth, log, side, db };
}
const LIVE = `h.${Buffer.from(JSON.stringify({ session_id: "here" })).toString("base64url")}.s`;
const VOUCHED = 'side confirm_session {"p_session":"here"}';

describe("'Confirm it's you' on the phone, decided as the web decides it", () => {
  it("the authenticator code when there is a VERIFIED factor, the password otherwise", async () => {
    expect(await stepUpFor(fakeAuth({ factors: [{ id: "f1", factor_type: "totp", status: "verified" }] }).auth))
      .toEqual({ mode: "totp", factorId: "f1" });
    expect(await stepUpFor(fakeAuth({ factors: [{ id: "f1", factor_type: "totp", status: "unverified" }] }).auth))
      .toEqual({ mode: "password" });
    expect(await stepUpFor(fakeAuth({}).auth)).toEqual({ mode: "password" });
  });

  // 18 Dec 2026, DEFECT: an account made with "Continue with Google" has no
  // password, and the phone asked for one anyway, so those accounts (9 of 25
  // on 26 Nov) could never delete themselves from the app — the step Google
  // Play requires. The web fixed this with an emailed code (core step-up).
  it("an account with no password gets a code emailed instead, never a password prompt", async () => {
    const google = fakeAuth({ identities: [{ provider: "google" }] });
    expect(await stepUpFor(google.auth)).toEqual({ mode: "email_code", email: "maya@example.com" });
    // The authenticator still wins over everything.
    const both = fakeAuth({
      identities: [{ provider: "google" }],
      factors: [{ id: "f1", factor_type: "totp", status: "verified" }],
    });
    expect(await stepUpFor(both.auth)).toEqual({ mode: "totp", factorId: "f1" });
  });

  it("the emailed code is sent without creating an account, then checked as an email OTP", async () => {
    const { auth, log, side, db } = fakeAuth({ identities: [{ provider: "google" }], token: LIVE });
    expect(await sendIdentityCode(side.auth, "maya@example.com")).toEqual({ ok: true, wait: 30 });
    expect(await confirmIdentity(auth, { mode: "email_code", email: "maya@example.com" }, "12 34 56", side, db)).toBeNull();
    expect(log).toEqual(["otp maya@example.com create=false", "session", "verifyotp maya@example.com 123456 email", VOUCHED]);

    const bad = fakeAuth({ identities: [{ provider: "google" }], otpError: { message: "no" }, token: LIVE });
    expect(await sendIdentityCode(bad.side.auth, "maya@example.com")).toEqual({
      ok: false,
      error: expect.stringMatching(/Couldn't send/),
    });
    expect(await confirmIdentity(bad.auth, { mode: "email_code", email: "maya@example.com" }, "123456", bad.side, bad.db)).toBe(
      "That code didn't match.",
    );
  });

  it("a code goes to that factor, digits only", async () => {
    const { auth, log, side, db } = fakeAuth({});
    expect(await confirmIdentity(auth, { mode: "totp", factorId: "f1" }, "12 34-56", side, db)).toBeNull();
    expect(log).toEqual(["verify f1 123456"]);
  });

  it("a password is checked against the account's own email", async () => {
    const { auth, log, side, db } = fakeAuth({ token: LIVE });
    expect(await confirmIdentity(auth, { mode: "password" }, "hunter2", side, db)).toBeNull();
    expect(log).toEqual(["session", "password maya@example.com hunter2", VOUCHED]);
    // Right, but the database would not take it: that is not a yes.
    const no = fakeAuth({ token: LIVE, vouchError: { message: "x" } });
    expect(await confirmIdentity(no.auth, { mode: "password" }, "hunter2", no.side, no.db)).toMatch(/Couldn't confirm/);
  });

  it("a backup code is spent for the session in use", async () => {
    const { auth, log, side, db } = fakeAuth({});
    expect(await confirmIdentity(auth, { mode: "backup" }, "AB12C3DE45", side, db)).toBeNull();
    expect(log).toEqual(['pass_with_backup_code {"p_code":"ab12c-3de45"}']);
  });

  it("a wrong answer is a message, and an empty one never reaches GoTrue", async () => {
    const wrong = fakeAuth({ verifyError: new Error("bad"), passwordError: new Error("bad"), token: LIVE });
    expect(await confirmIdentity(wrong.auth, { mode: "totp", factorId: "f1" }, "000000", wrong.side, wrong.db)).toBe("That code didn't match.");
    expect(await confirmIdentity(wrong.auth, { mode: "password" }, "x", wrong.side, wrong.db)).toBe("That password isn't right.");

    const empty = fakeAuth({});
    expect(await confirmIdentity(empty.auth, { mode: "password" }, "  ", empty.side, empty.db)).toMatch(/Enter your password/);
    expect(await confirmIdentity(empty.auth, { mode: "totp", factorId: "f1" }, "ab", empty.side, empty.db)).toMatch(/6-digit/);
    expect(empty.log).toEqual([]);
  });
});

describe("deleting from the phone", () => {
  const ok: DeleteTransport = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });

  it("sends the session's token, then forgets the session locally", async () => {
    const { auth, log } = fakeAuth({ token: "after-stepup" });
    const seen: string[] = [];
    const r = await deleteMyAccount({
      auth,
      site: "https://app.hypefy.chat",
      transport: async (url, init) => {
        seen.push(`${url} ${init.headers.Authorization}`);
        return ok(url, init);
      },
    });
    expect(r).toEqual({ ok: true });
    expect(seen).toEqual(["https://app.hypefy.chat/api/account/delete Bearer after-stepup"]);
    // Local: GoTrue no longer has this user to revoke a session for.
    expect(log).toEqual(["session", "signout local"]);
  });

  it("a refused deletion keeps the person signed in, and says why", async () => {
    const { auth, log } = fakeAuth({});
    const r = await deleteMyAccount({
      auth,
      site: "",
      transport: async () => ({ ok: false, status: 403, json: async () => ({ error: "mfa_required" }) }),
    });
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/authenticator/) });
    expect(log).not.toContain("signout local");
  });

  it("with no session it sends nothing", async () => {
    const { auth } = fakeAuth({ token: null });
    const sent = vi.fn(ok);
    const r = await deleteMyAccount({ auth, site: "", transport: sent });
    expect(r.ok).toBe(false);
    expect(sent).not.toHaveBeenCalled();
  });
});

// ─── the route, called ──────────────────────────────────────────────────────

const route = vi.hoisted(() => ({
  tokenUser: null as null | { id: string; factors?: { status: string }[] },
  cookieUser: null as null | { id: string; factors?: { status: string }[] },
  /** What the database answers second_factor_ok with, asked as the caller. */
  passed: { data: true, error: null } as { data: boolean | null; error: { code: string } | null },
  askedAs: [] as unknown[],
  getUserArgs: [] as unknown[],
  deleted: [] as string[],
  cookieClientMade: 0,
  subs: [] as Record<string, unknown>[],
}));

vi.mock("@sentry/nextjs", () => ({ captureException: () => {} }));
vi.mock("@/lib/account-files", () => ({ removeFilesOf: async () => ({ ok: true, removed: 0 }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    route.cookieClientMade++;
    return {
      auth: {
        getUser: async () => ({ data: { user: route.cookieUser } }),
      },
      rpc: async (fn: string) => (route.askedAs.push(`cookie ${fn}`), route.passed),
    };
  },
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: (_url: string, key: string, options?: { global?: { headers?: { Authorization?: string } } }) => ({
    // Only the service key can be asked about anybody's plans here.
    from: (table: string) => ({
      select: () => ({
        eq: async (_c: string, id: string) =>
          key === "service" && table === "subscriptions"
            ? { data: route.subs.filter((s) => s.user_id === id), error: null }
            : { data: null, error: { code: "42501" } },
      }),
    }),
    rpc: async (fn: string) => (route.askedAs.push(`${options?.global?.headers?.Authorization} ${fn}`), route.passed),
    auth: {
      getUser: async (jwt: unknown) => {
        route.getUserArgs.push(jwt);
        return { data: { user: route.tokenUser } };
      },
      admin: {
        deleteUser: async (id: string) => {
          route.deleted.push(id);
          return { error: null };
        },
      },
    },
  }),
}));

/** An unsigned JWT carrying an aal claim — readAal only decodes. */
function jwt(aal: string): string {
  const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, "");
  return `${b64({ alg: "none" })}.${b64({ aal })}.sig`;
}

describe("POST /api/account/delete, from a phone with no cookie", () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.test";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
    Object.assign(route, {
      tokenUser: null,
      cookieUser: null,
      passed: { data: true, error: null },
      askedAs: [],
      getUserArgs: [],
      deleted: [],
      cookieClientMade: 0,
      subs: [],
    });
  });
  afterEach(() => {
    process.env = { ...env };
  });

  async function post(headers: Record<string, string> = {}) {
    const { POST } = await import("@/app/api/account/delete/route");
    return POST(new Request("https://app.hypefy.chat/api/account/delete", { method: "POST", headers }));
  }

  it("deletes the account the token belongs to, validated against GoTrue", async () => {
    const token = jwt("aal1");
    route.tokenUser = { id: "u-phone" };
    const res = await post({ Authorization: `Bearer ${token}` });
    expect(res.status).toBe(200);
    expect(route.getUserArgs).toEqual([token]);
    expect(route.deleted).toEqual(["u-phone"]);
  });

  it("a token GoTrue does not accept is a 401, and never falls through to a cookie", async () => {
    route.tokenUser = null;
    route.cookieUser = { id: "u-cookie" };
    const res = await post({ Authorization: "Bearer forged" });
    expect(res.status).toBe(401);
    expect(route.cookieClientMade).toBe(0);
    expect(route.deleted).toEqual([]);
  });

  /*
   * 23 Dec 2026: the route read the token's aal itself. With email codes on,
   * somebody holding only the password can set up their own authenticator and
   * be aal2, so that let them delete the account. Which authenticators count
   * is the database's to say (0243), so it is asked, as the caller.
   */
  it("a session the database has not let in cannot delete, even at aal2", async () => {
    route.tokenUser = { id: "u-mfa", factors: [{ status: "verified" }] };
    const token = jwt("aal2");
    for (const refused of [{ data: null, error: { code: "PT403" } }, { data: false, error: null }]) {
      route.passed = refused;
      const res = await post({ Authorization: `Bearer ${token}` });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "mfa_required" });
    }
    expect(route.deleted).toEqual([]);
    expect(route.askedAs[0]).toBe(`Bearer ${token} second_factor_ok`);

    route.passed = { data: true, error: null };
    expect((await post({ Authorization: `Bearer ${token}` })).status).toBe(200);
    expect(route.deleted).toEqual(["u-mfa"]);
  });

  it("a database that did not answer is not a yes", async () => {
    route.tokenUser = { id: "u" };
    route.passed = { data: null, error: { code: "57014" } };
    expect((await post({ Authorization: "Bearer t" })).status).toBe(503);
    expect(route.deleted).toEqual([]);
  });

  /*
   * 29 Dec 2026: deleting the account deleted our row for the plan and told
   * nobody, so Razorpay would have gone on charging every month.
   */
  it("stops the plan renewing before the account goes", async () => {
    const calls: string[] = [];
    const answers = { ok: true };
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method} ${url} ${init?.body ?? ""} deleted=${route.deleted.length}`);
      return new Response(JSON.stringify({ status: "active" }), { status: answers.ok ? 200 : 500 });
    });
    Object.assign(process.env, {
      RAZORPAY_KEY_ID: "k", RAZORPAY_KEY_SECRET: "s", RAZORPAY_PLAN_VERIFIED: "v", RAZORPAY_PLAN_PREMIUM: "p",
    });
    route.tokenUser = { id: "u-paying" };
    route.subs = [
      { user_id: "u-paying", provider: "razorpay", provider_ref: "sub_1", status: "active", cancel_at_period_end: false },
      { user_id: "someone", provider: "razorpay", provider_ref: "sub_2", status: "active", cancel_at_period_end: false },
    ];
    try {
      answers.ok = false;
      const kept = await post({ Authorization: "Bearer t" });
      expect(kept.status).toBe(502);
      expect((await kept.json()).error).toMatch(/Nothing was deleted/);
      expect(route.deleted).toEqual([]);

      answers.ok = true;
      calls.length = 0;
      expect((await post({ Authorization: "Bearer t" })).status).toBe(200);
      expect(calls).toEqual([
        'POST https://api.razorpay.com/v1/subscriptions/sub_1/cancel {"cancel_at_cycle_end":0} deleted=0',
      ]);
      expect(route.deleted).toEqual(["u-paying"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("the website's cookie path still works, and still 401s without a session", async () => {
    route.cookieUser = { id: "u-web" };
    expect((await post()).status).toBe(200);
    expect(route.getUserArgs).toEqual([]);
    expect(route.deleted).toEqual(["u-web"]);

    route.cookieUser = null;
    expect((await post()).status).toBe(401);
  });

  it("and the cookie path asks as the cookie's session", async () => {
    route.cookieUser = { id: "u-web-mfa", factors: [{ status: "verified" }] };
    route.passed = { data: null, error: { code: "PT403" } };
    expect((await post()).status).toBe(403);
    expect(route.askedAs).toEqual(["cookie second_factor_ok"]);
    expect(route.deleted).toEqual([]);
  });
});

// ─── the gate and the footer ────────────────────────────────────────────────

describe("what the phone opens on the website", () => {
  it("the deletion route is past the invite gate — the phone can never carry its cookie", () => {
    expect(isOpenPath(DELETE_ACCOUNT_PATH)).toBe(true);
  });

  it("every legal link is a page the gate leaves open, and one the website's footer has", () => {
    const web = read("src/app/(app)/settings/page.tsx");
    expect(LEGAL_LINKS.length).toBeGreaterThan(3);
    for (const link of LEGAL_LINKS) {
      expect(isOpenPath(link.path), `${link.path} opens on the invite wall`).toBe(true);
      expect(web, `${link.path} is not in the website's footer`).toContain(`href="${link.path}"`);
      expect(web).toContain(link.label);
    }
  });
});

// ─── the screens' wiring (needs a device, so read) ─────────────────────────

describe("the path /delete-account promises: profile → Settings → Account → Delete", () => {
  it("the public page still describes that path", () => {
    const page = read("src/app/(legal)/delete-account/page.tsx");
    expect(page).toMatch(/Open your profile, then Settings\./);
    expect(page).toMatch(/Choose Account\./);
  });

  it("the loaded Profile tab opens Settings", () => {
    const tab = body("apps/mobile/app/(tabs)/profile.tsx");
    const actions = tab.slice(tab.indexOf("ownActions={"));
    expect(actions).toMatch(/router\.push\("\/settings"\)/);
  });

  it("Settings opens Account", () => {
    /*
     * Changed 15 Dec: the hub draws its General rows from SETTINGS_ROWS
     * (src/settings/rows.ts) rather than one hand-written Account row, so
     * the row is asserted in the data and the hub is asserted to push each
     * row's own path.
     */
    expect(SETTINGS_ROWS.find((r) => r.label === "Account")?.path).toBe("/settings/account");
    const hub = body("apps/mobile/app/settings/index.tsx");
    expect(hub).toMatch(/SETTINGS_ROWS\.map\(/);
    expect(hub).toMatch(/onPress=\{\(\) => router\.push\(row\.path\)\}/);
  });

  it("Account renders the Danger zone with the username, and a sign-out", () => {
    const acct = body("apps/mobile/app/settings/account.tsx");
    expect(acct).toMatch(/<DeleteAccount username=\{state\.username\} \/>/);
    expect(acct).toMatch(/<SignOutRow \/>/);
  });

  it("the button asks who you are before it deletes, and leaves after", () => {
    const src = body("apps/mobile/src/settings/DeleteAccount.tsx");
    // The asking itself is the shared step, tested where it lives.
    expect(src).toMatch(/const \{ ask, stepUp \} = useStepUp\(\{ backup: true \}\)/);
    expect(src).toMatch(/\{stepUp\}/);

    const destroy = src.slice(src.indexOf("const destroy"), src.indexOf("return (\n    <View style={styles.zone}>"));
    expect(destroy).toMatch(/^const destroy = async \(\) => \{\s*if \(!armed \|\| busy\) return;/);
    const gate = destroy.indexOf("if (!(await ask())) return;");
    const del = destroy.indexOf("await deleteMyAccount(");
    const leave = destroy.indexOf('router.replace("/onboarding")');
    expect(gate).toBeGreaterThan(-1);
    expect(del).toBeGreaterThan(gate);
    expect(leave).toBeGreaterThan(del);
    // Leaving only on success.
    expect(destroy.slice(del, leave)).toMatch(/if \(!result\.ok\) \{\s*setError\(result\.error\);\s*return;/);
    // And to the real site, with the real token.
    expect(destroy).toMatch(/site: siteOrigin\(\)/);
  });

  it("the typed word arms the button through the shared rule", () => {
    const src = body("apps/mobile/src/settings/DeleteAccount.tsx");
    expect(src).toMatch(/const armed = isArmed\(typed, username\)/);
    expect(src).toMatch(/disabled=\{!armed \|\| busy\}/);
  });
});
