// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import {
  USERNAME_SIGNIN_PATH,
  UNCONFIRMED,
  WRONG_LOGIN,
  WRONG_NAME_LOGIN,
  readSignInName,
  signInWithName,
  typedEmail,
} from "@hypefy/core/username-signin";
import {
  TRIES_PER_IP,
  IP_WINDOW_SECONDS,
  TRIES_PER_USERNAME,
  USERNAME_WINDOW_SECONDS,
  usernameSignIn,
  type UsernameSignInDeps,
} from "@/lib/username-signin-server";
import { isOpenPath } from "@/lib/invite-gate";

/**
 * Signing in with a username (phone login plan, step 1).
 *
 * Supabase only knows email addresses, so something has to turn a username
 * into one. The thing these tests hold is where: on the server, with the
 * address never sent back, and with every refusal reading the same.
 */

const EMAIL = "maya.private@example.test";
const TOKENS = { access_token: "at", refresh_token: "rt" };

// ── The Supabase the route talks to ───────────────────────────────────────
const live = vi.hoisted(() => ({
  profile: { id: "u1" } as { id: string } | null,
  profileError: null as { message: string } | null,
  userError: null as { message: string } | null,
  limited: [] as string[],
  limiterKeys: [] as { p_key: string; p_limit: number; p_window_seconds: number }[],
  allow: () => true as boolean,
  askedFor: [] as [string, unknown][],
  passwordCalls: [] as { key: string; email: string; password: string; ua: unknown }[],
  // What the browser's own client was asked to do.
  web: [] as [string, unknown][],
  person: null as Record<string, unknown> | null,
  refuse: null as { code: string; message: string } | null,
  looked: [] as unknown[],
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: (_url: string, key: string, opts?: { global?: { headers?: Record<string, string> } }) => ({
    rpc: async (_name: string, args: (typeof live.limiterKeys)[number]) => {
      live.limiterKeys.push(args);
      return { data: live.allow(), error: null };
    },
    from: () => ({
      select: () => ({
        eq: (column: string, value: unknown) => {
          live.askedFor.push([column, value]);
          return { maybeSingle: async () => ({ data: live.profile, error: live.profileError }) };
        },
      }),
    }),
    auth: {
      admin: { getUserById: async (id: string) =>
        live.userError
          ? { data: { user: null }, error: live.userError }
          : { data: { user: { id, email: "maya.private@example.test" } }, error: null } },
      signInWithPassword: async (a: { email: string; password: string }) => {
        live.passwordCalls.push({ key, ...a, ua: opts?.global?.headers?.["User-Agent"] });
        return a.password === "right"
          ? {
              data: {
                session: { access_token: "at", refresh_token: "rt", user: { id: "u1", email: a.email } },
                user: { id: "u1", email: a.email },
              },
              error: null,
            }
          : { data: { session: null, user: null }, error: { status: 400, code: "invalid_credentials", message: "Invalid login credentials" } };
      },
    },
  }),
}));
vi.mock("@sentry/nextjs", () => ({ captureException: () => {} }));

describe("what was typed", () => {
  it("is an email when it has an @ inside it, and a username otherwise", () => {
    expect(readSignInName(" maya@example.test ")).toEqual({ kind: "email", email: "maya@example.test" });
    expect(readSignInName(" Maya.Rao ")).toEqual({ kind: "username", username: "maya.rao" });
    // How a username is written everywhere else in the app.
    expect(readSignInName("@maya")).toEqual({ kind: "username", username: "maya" });
    expect(readSignInName("  ")).toEqual({ kind: "empty" });
    expect(readSignInName("@")).toEqual({ kind: "empty" });
  });

  it("gives an address for codes and resets only when an address was typed", () => {
    expect(typedEmail(" maya@example.test ")).toBe("maya@example.test");
    expect(typedEmail("maya")).toBe("");
    expect(typedEmail("@maya")).toBe("");
  });
});

describe("the shared sign-in, as both clients call it", () => {
  function setup(answer: { ok: boolean; body: unknown } | "offline") {
    const calls: [string, unknown][] = [];
    const reply = (kind: string) => async (args: unknown) => {
      calls.push([kind, args]);
      return { data: { session: { kind }, user: { id: "u1" } }, error: null };
    };
    const run = (name: string) =>
      signInWithName({
        auth: { signInWithPassword: reply("password"), setSession: reply("session") },
        transport: async (url, init) => {
          calls.push(["post", { url, body: JSON.parse(init.body), headers: init.headers }]);
          if (answer === "offline") throw new Error("network");
          return { ok: answer.ok, json: async () => answer.body };
        },
        site: "https://site.test",
        name,
        password: " pass word ",
      });
    return { calls, run };
  }

  it("sends an email straight to Supabase, never to the site", async () => {
    const { calls, run } = setup({ ok: true, body: TOKENS });
    await run("maya@example.test");
    expect(calls).toEqual([["password", { email: "maya@example.test", password: " pass word " }]]);
  });

  it("sends a username to the site, then keeps the session it got", async () => {
    const { calls, run } = setup({ ok: true, body: TOKENS });
    const out = await run("@Maya");
    expect(calls).toEqual([
      [
        "post",
        {
          url: "https://site.test/api/auth/username",
          body: { username: "maya", password: " pass word " },
          headers: { "Content-Type": "application/json" },
        },
      ],
      ["session", TOKENS],
    ]);
    expect(out).toEqual({ data: { session: { kind: "session" }, user: { id: "u1" } }, error: null });
  });

  it("passes the site's refusal on, and keeps no session", async () => {
    const { calls, run } = setup({ ok: false, body: { error: WRONG_LOGIN } });
    const out = await run("maya");
    // A half-made account can only use its email, so the way out is said.
    expect(out.error).toEqual({ message: WRONG_NAME_LOGIN });
    expect(WRONG_NAME_LOGIN).toContain("get a code by email");
    expect(calls.map(([k]) => k)).toEqual(["post"]);
  });

  it("does not take a refusal, or half an answer, for a session", async () => {
    for (const bad of [
      { ok: false, body: TOKENS },
      { ok: true, body: { access_token: "at" } },
      { ok: true, body: null },
    ]) {
      const { calls, run } = setup(bad);
      expect((await run("maya")).error?.message).toBe("Couldn't sign you in. Try again.");
      expect(calls.map(([k]) => k)).toEqual(["post"]);
    }
  });

  it("says so when the site cannot be reached, or nothing was typed", async () => {
    expect((await setup("offline").run("maya")).error?.message).toMatch(/Check your connection/);
    const empty = setup({ ok: true, body: TOKENS });
    expect((await empty.run(" ")).error?.message).toBe("Enter your username or email.");
    expect((await empty.run("not a name")).error?.message).toBe(WRONG_NAME_LOGIN);
    expect(empty.calls).toEqual([]);
  });
});

describe("the server's half", () => {
  const seen: string[] = [];
  const deps = (over: Partial<UsernameSignInDeps> = {}): UsernameSignInDeps => ({
    ipAllowed: async () => (seen.push("ip"), true),
    usernameAllowed: async (u) => (seen.push(`name:${u}`), true),
    emailFor: async (u) => (seen.push(`email:${u}`), EMAIL),
    checkPassword: async (e) => (seen.push(`password:${e}`), { session: TOKENS, error: null }),
    ...over,
  });
  const good = { username: " Maya ", password: "right" };
  beforeEach(() => void (seen.length = 0));

  it("counts both tries before it looks at the account", async () => {
    expect((await usernameSignIn(good, deps())).status).toBe(200);
    expect(seen).toEqual(["ip", "name:maya", "email:maya", `password:${EMAIL}`]);
  });

  it("stops at either limit without looking at the account", async () => {
    for (const over of [{ ipAllowed: async () => false }, { usernameAllowed: async () => false }]) {
      seen.length = 0;
      expect((await usernameSignIn(good, deps(over))).status).toBe(429);
      expect(seen.some((s) => s.startsWith("email") || s.startsWith("password"))).toBe(false);
    }
  });

  it("one address cannot spend a username's whole allowance", () => {
    const perHour = TRIES_PER_IP * (USERNAME_WINDOW_SECONDS / IP_WINDOW_SECONDS);
    expect(perHour).toBeLessThan(TRIES_PER_USERNAME);
  });

  it("an unknown name, a wrong password and a banned account read the same", async () => {
    const wrong = (code: string) => async () => ({ session: null, error: { status: 400, code, message: code } });
    const answers = [
      await usernameSignIn(good, deps({ emailFor: async () => null })),
      await usernameSignIn(good, deps({ checkPassword: wrong("invalid_credentials") })),
      await usernameSignIn(good, deps({ checkPassword: wrong("user_banned") })),
      await usernameSignIn({ ...good, username: "no such name!" }, deps()),
    ];
    for (const a of answers) expect(a).toEqual({ status: 401, body: { error: WRONG_LOGIN } });
  });

  it("a failure of ours is not called a wrong password", async () => {
    const down = [
      await usernameSignIn(good, deps({ emailFor: async () => { throw new Error("db"); } })),
      await usernameSignIn(good, deps({ checkPassword: async () => ({ session: null, error: { status: 0, message: "fetch failed" } }) })),
      await usernameSignIn(good, deps({ checkPassword: async () => ({ session: null, error: { status: 502, message: "bad gateway" } }) })),
    ];
    for (const a of down) {
      expect(a.status).toBe(503);
      expect(JSON.stringify(a.body)).toContain("Use your email instead");
    }
  });

  it("passes on Supabase's own limit and an unconfirmed email", async () => {
    const say = (error: { status: number; code: string; message: string }) =>
      usernameSignIn(good, deps({ checkPassword: async () => ({ session: null, error }) }));
    expect((await say({ status: 429, code: "over_request_rate_limit", message: "x" })).status).toBe(429);
    expect(await say({ status: 400, code: "email_not_confirmed", message: "Email not confirmed" })).toEqual({
      status: 401,
      body: { error: UNCONFIRMED },
    });
  });

  it("refuses a body that is not two strings, before counting anything", async () => {
    for (const bad of [null, "x", {}, { username: "maya" }, { username: "maya", password: "" }, { username: ["maya"], password: "x" }]) {
      expect((await usernameSignIn(bad, deps())).status).toBe(400);
    }
    expect(seen).toEqual([]);
  });
});

describe("the route itself", () => {
  const post = async (body: unknown, ip = "1.2.3.4") => {
    const { POST } = await import("@/app/api/auth/username/route");
    const res = await POST(
      new Request("https://app.test/api/auth/username", {
        method: "POST",
        headers: { "x-forwarded-for": ip, "user-agent": "Phone 1" },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
    );
    return { status: res.status, text: await res.text(), cache: res.headers.get("cache-control") };
  };
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    live.profile = { id: "u1" };
    live.profileError = live.userError = null;
    live.allow = () => true;
    live.limiterKeys.length = live.askedFor.length = live.passwordCalls.length = 0;
  });
  afterEach(() => vi.unstubAllEnvs());

  it("answers with the two tokens and nothing else, uncached", async () => {
    const out = await post({ username: "Maya", password: "right" });
    expect(out.status).toBe(200);
    expect(JSON.parse(out.text)).toEqual(TOKENS);
    expect(out.cache).toBe("no-store");
    expect(live.askedFor).toEqual([["username", "maya"]]);
  });

  it("never sends the address, whatever happens", async () => {
    const texts = [
      await post({ username: "maya", password: "right" }),
      await post({ username: "maya", password: "wrong" }),
      ((live.profile = null), await post({ username: "maya", password: "right" })),
      ((live.profileError = { message: EMAIL }), await post({ username: "maya", password: "right" })),
    ].map((r) => r.text);
    expect(live.passwordCalls[0].email).toBe(EMAIL); // it was in reach
    for (const t of texts) expect(t).not.toContain("example.test");
  });

  it("a lookup that failed is our failure, not a wrong password", async () => {
    live.profile = null;
    live.profileError = { message: "timeout" };
    expect((await post({ username: "maya", password: "right" })).status).toBe(503);
    live.profile = { id: "u1" };
    live.profileError = null;
    live.userError = { message: "timeout" };
    const out = await post({ username: "maya", password: "right" });
    expect(out.status).toBe(503);
    expect(out.text).toContain("Use your email instead");
  });

  it("checks the password with the public key, as the device that asked", async () => {
    await post({ username: "maya", password: "right" });
    expect(live.passwordCalls).toEqual([{ key: "anon-key", email: EMAIL, password: "right", ua: "Phone 1" }]);
  });

  it("counts by address and by username, each on its own", async () => {
    await post({ username: "maya", password: "wrong" }, "1.1.1.1");
    await post({ username: "maya", password: "wrong" }, "2.2.2.2");
    await post({ username: "zoe", password: "wrong" }, "1.1.1.1");
    const [ipA, mayaA, ipB, mayaB, ipA2, zoe] = live.limiterKeys;
    expect(ipA).toMatchObject({ p_limit: TRIES_PER_IP, p_window_seconds: IP_WINDOW_SECONDS });
    expect(mayaA).toMatchObject({ p_limit: TRIES_PER_USERNAME, p_window_seconds: USERNAME_WINDOW_SECONDS });
    expect(ipB.p_key).not.toBe(ipA.p_key);
    expect(ipA2.p_key).toBe(ipA.p_key);
    expect(mayaB.p_key).toBe(mayaA.p_key);
    expect(zoe.p_key).not.toBe(mayaA.p_key);
  });

  it("still limits one username from many addresses when the database cannot count", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    let last = 0;
    for (let i = 0; i <= TRIES_PER_USERNAME; i++) {
      last = (await post({ username: "fallback.name", password: "wrong" }, `10.0.${i}.1`)).status;
    }
    expect(last).toBe(429);
  });

  it("answers a body that is not JSON", async () => {
    expect((await post("{")).status).toBe(400);
  });

  it("is reachable by the phone, which has no invite cookie, and is where the clients post", () => {
    expect(USERNAME_SIGNIN_PATH).toBe("/api/auth/username");
    expect(isOpenPath("/api/auth/username")).toBe(true);
    expect(isOpenPath("/api/auth")).toBe(false);
  });
});

// ── The website's card ────────────────────────────────────────────────────
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: (to: string) => live.web.push(["push", to]), refresh() {} }),
}));
vi.mock("@/lib/native", () => ({ isNative: () => false }));
vi.mock("@/lib/native-auth", () => ({ startNativeGoogleSignIn: async () => null }));
vi.mock("@/lib/pending-oauth", () => ({ stashPendingOAuth: () => {} }));
vi.mock("@/lib/saved-accounts", () => ({ saveSession: () => {}, SAVED_PROFILE_COLUMNS: "" }));
vi.mock("@/lib/e2ee/vault", () => ({ confirmRecovery: async () => true, ensureEncryption: async () => ({ state: "none" }) }));
vi.mock("@/components/e2ee/RecoveryCodeScreen", () => ({ RecoveryCodeScreen: () => null }));
vi.mock("@/lib/supabase/client", () => {
  const say = (kind: string) => async (args: unknown) => {
    live.web.push([kind, args]);
    return { data: { session: null, user: { id: "u1" } }, error: null };
  };
  return {
    createClient: () => ({
      from: () => ({
        select: () => ({
          eq: (_c: string, value: unknown) => {
            live.looked.push(value);
            return { maybeSingle: async () => ({ data: live.person, error: null }) };
          },
        }),
      }),
      auth: {
        signInWithPassword: async (args: unknown) =>
          live.refuse ? { data: { session: null, user: null }, error: live.refuse } : say("password")(args),
        resend: async (a: { type: string; email: string }) => {
          live.web.push(["resend", { type: a.type, email: a.email }]);
          return { error: null };
        },
        setSession: say("session"),
        signInWithOtp: say("otp"),
      },
    }),
  };
});
vi.mock("@/lib/supabase/side", () => ({
  createSideClient: () => ({
    auth: {
      resetPasswordForEmail: async (address: string) => {
        live.web.push(["reset", address]);
        return { data: {}, error: null };
      },
    },
  }),
}));

describe("the website's sign-in card", () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    live.web.length = 0;
    live.person = null;
    live.refuse = null;
    live.looked.length = 0;
    window.history.replaceState(null, "", "/signin");
    vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
      live.web.push(["post", [url, JSON.parse(init.body)]]);
      return { ok: true, json: async () => TOKENS };
    });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    const { AuthCard } = await import("@/components/auth/AuthCard");
    await act(async () => root.render(createElement(AuthCard, { mode: "signin" } as never)));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });
  // The name is asked for first, then the password on the next step. The
  // sheets open outside the page's own box, so look in the whole document.
  const labelled = (words: string) => {
    const label = [...document.querySelectorAll("label")].find((l) => l.textContent === words);
    return document.getElementById(label!.htmlFor) as HTMLInputElement;
  };
  const field = () => labelled("Username or email");
  async function type(input: HTMLInputElement, value: string) {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const press = (words: string) =>
    act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === words)!.click());

  it("lets a username be submitted: the field is not an email field", async () => {
    await type(field(), "maya");
    expect(field().checkValidity()).toBe(true);
  });

  it("signs a username in through the site, and goes home", async () => {
    await type(field(), "Maya");
    await press("Next");
    await type(host.querySelector('input[type="password"]') as HTMLInputElement, "secret1");
    await press("Sign in");
    expect(live.web).toEqual([
      ["post", ["/api/auth/username", { username: "maya", password: "secret1" }]],
      ["session", TOKENS],
      ["push", "/home"],
    ]);
  });

  it("takes a member past the invite wall before going home", async () => {
    const order: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      order.push(url);
      return { ok: true, json: async () => TOKENS };
    });
    await type(field(), "maya");
    await press("Next");
    await type(host.querySelector('input[type="password"]') as HTMLInputElement, "secret1");
    await press("Sign in");
    expect(order).toEqual(["/api/auth/username", "/api/gate/member"]);
    expect(live.web.at(-1)).toEqual(["push", "/home"]);
  });

  it("picks up a sign-up that stopped before its code: a new one is sent", async () => {
    live.refuse = { code: "email_not_confirmed", message: "Email not confirmed" };
    await type(field(), "maya@example.test");
    await press("Next");
    await type(host.querySelector('input[type="password"]') as HTMLInputElement, "secret1");
    await press("Sign in");
    expect(live.web.slice(-2)).toEqual([
      ["resend", { type: "signup", email: "maya@example.test" }],
      ["push", "/check-email?email=maya%40example.test"],
    ]);
  });

  it("says a wrong email password in our words, not the provider's", async () => {
    live.refuse = { code: "invalid_credentials", message: "Invalid login credentials" };
    await type(field(), "maya@example.test");
    await press("Next");
    await type(host.querySelector('input[type="password"]') as HTMLInputElement, "wrong");
    await press("Sign in");
    expect(host.textContent).toContain(WRONG_LOGIN);
    expect(host.textContent).not.toContain("Invalid login credentials");
  });

  it("says the sign-in is wrong, and offers the email", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: false, json: async () => ({ error: WRONG_LOGIN }) }));
    await type(field(), "maya");
    await press("Next");
    await type(host.querySelector('input[type="password"]') as HTMLInputElement, "wrong");
    await press("Sign in");
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(WRONG_NAME_LOGIN);
    expect(host.textContent).not.toContain("Something went wrong");
    // Typing again is an answer to it.
    await type(host.querySelector('input[type="password"]') as HTMLInputElement, "right");
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it("shows who a username belongs to, and only the address for an email", async () => {
    live.person = { id: "u1", display_name: "Maya Rao", username: "maya", avatar_url: null, avatar_hue: 10, banner_url: null };
    await type(field(), "maya");
    await press("Next");
    expect(host.querySelector("h1")!.textContent).toBe("Maya Rao");
    expect(host.textContent).toContain("@maya");
    // No banner of their own: the photos stand in for it.
    expect(host.querySelector("[data-wall]")).not.toBeNull();
    await press("Not you?");
    await vi.waitFor(() => expect(host.textContent).toContain("Welcome back."));
    live.looked.length = 0;
    await type(field(), "maya@example.test");
    await press("Next");
    // Nothing is looked up, so nothing can say whether the address has an account.
    expect(live.looked).toEqual([]);
    expect(host.querySelector("h1")!.textContent).toBe("Your password.");
    expect(host.textContent).toContain("maya@example.test");
  });

  it("goes on to the password for a username nobody has, and does not say so", async () => {
    await type(field(), "nobody");
    await press("Next");
    expect(host.querySelector("h1")!.textContent).toBe("Your password.");
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it("asks for the email before sending a code or a reset link", async () => {
    await type(field(), "maya");
    await press("Next");
    await press("Email me a code instead");
    // A username must not reveal, or stand in for, the address behind it.
    expect(labelled("Email").value).toBe("");
    await press("Send my code");
    expect(document.body.textContent).toContain("Type the email on your account.");
    expect(live.web).toEqual([]);
    await type(labelled("Email"), " maya@example.test ");
    await press("Send my code");
    expect(live.web[0]).toEqual(["otp", expect.objectContaining({ email: "maya@example.test", options: { shouldCreateUser: false } })]);
  });

  it("sends nothing to an address that is not one", async () => {
    await type(field(), "maya@test");
    await press("Next");
    await press("Forgot password?");
    await press("Send reset link");
    expect(document.body.textContent).toContain("Check your email address. Something is missing.");
    expect(document.body.textContent).not.toContain("reset link sent");
    await press("Send reset link");
    expect(live.web).toEqual([]);
  });

  it("sends a reset link from its own sheet", async () => {
    await type(field(), " maya@example.test ");
    await press("Next");
    await press("Forgot password?");
    expect(labelled("Email").value).toBe("maya@example.test");
    await press("Send reset link");
    expect(live.web[0]).toEqual(["reset", "maya@example.test"]);
    expect(host.textContent).toContain("Password reset link sent to maya@example.test.");
  });
});

describe("the phone's card matches", () => {
  // React Native cannot render here, so this half is read. Comments out first.
  const strip = (p: string) =>
    readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  const phone = strip("apps/mobile/src/auth/AuthCard.tsx");

  it("asks for a username or an email, under those words", () => {
    expect(phone).toMatch(/label="Username or email"[\s\S]{0,300}?value=\{email\}\s*onChange=\{setEmail\}/);
  });

  it("calls the shared sign-in at the site, with what was typed", () => {
    const body = phone.slice(phone.indexOf("const submit = useCallback"), phone.indexOf("signUp("));
    expect(body).toMatch(
      /await signInWithName\(\{\s*auth: supabase\.auth,\s*transport: \(url, init\) => fetch\(url, init\),\s*site: siteOrigin\(\),\s*name: email,\s*password,\s*\}\)/,
    );
    expect(phone).not.toContain("signInWithPassword");
  });

  it("sends codes and resets only to an address", () => {
    for (const fn of ["emailCode", "forgotPassword"]) {
      const at = phone.indexOf(`const ${fn} = useCallback`);
      expect(at).toBeGreaterThan(-1);
      expect(phone.slice(at, at + 160)).toContain("const address = typedEmail(mailTo);");
    }
    // And the field that address comes from starts empty for a username.
    expect(phone).toContain('setMailTo(typedEmail(email) ?? "");');
  });

  it("looks up a username's photo, and never an email", () => {
    const body = phone.slice(phone.indexOf("async function nextToPassword"), phone.indexOf("function nextToAccount"));
    const guard = body.indexOf('if (who.kind === "username") {');
    expect(guard).toBeGreaterThan(-1);
    expect(body.indexOf('readSignInPerson(supabase as unknown as PersonDb, "username", who.username)')).toBeGreaterThan(guard);
    expect(body.match(/readSignInPerson\(|\.from\(/g)).toHaveLength(1);
  });
});
