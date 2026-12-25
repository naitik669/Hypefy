// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  checkPhoneCode,
  loadPhone,
  maskPhone,
  PHONE_PATH,
  PHONE_PROBLEM,
  readPhone,
  removePhone,
  sendPhoneCode,
  showPhone,
  type PhoneCaller,
} from "@hypefy/core/phone-number";
import {
  checkCode,
  keyed,
  newCode,
  phoneOpenTo,
  removeNumber,
  SEND_LIMITS,
  sendCode,
  type Finish,
  type PhoneDeps,
  type SendLimit,
} from "@/lib/phone-number-server";
import { sendWhatsAppCode } from "@/lib/whatsapp";
import { isOpenPath } from "@/lib/invite-gate";
import { wordDifferences } from "./helpers/screen-words";

/** Adding a phone number to an account (phone login plan, step 3). */

const PHONE = "+919876543210";
const ON = {
  WHATSAPP_TOKEN: "wa-secret",
  WHATSAPP_PHONE_ID: "555",
  WHATSAPP_TEMPLATE: "login_code",
  SUPABASE_SERVICE_ROLE_KEY: "service-secret",
};

// ── The Supabase and the WhatsApp the route talks to ──────────────────────
const live = vi.hoisted(() => ({
  user: { id: "u1" } as { id: string } | null,
  tokens: [] as (string | undefined)[],
  answers: {} as Record<string, { data: unknown; error: { code?: string; message: string } | null }>,
  calls: [] as { key: string; fn: string; args: unknown }[],
}));
vi.mock("@sentry/nextjs", () => ({ captureException: () => {}, captureMessage: () => {} }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client("cookie") }));
vi.mock("@supabase/supabase-js", () => ({ createClient: (_url: string, key: string) => client(key) }));
function client(key: string) {
  return {
    auth: { getUser: async (token?: string) => (live.tokens.push(token), { data: { user: live.user } }) },
    rpc: async (fn: string, args?: unknown) => {
      live.calls.push({ key, fn, args });
      return live.answers[fn] ?? { data: null, error: null };
    },
  };
}
import { DELETE, GET, POST, PUT } from "@/app/api/account/phone/route";

describe("reading a number", () => {
  it("takes the ways people write an Indian mobile number", () => {
    for (const typed of ["9876543210", "98765 43210", "+91 98765-43210", "919876543210", "0091 9876543210", "09876543210"]) {
      expect(readPhone(typed), typed).toBe(PHONE);
    }
  });

  it("refuses anything else", () => {
    for (const typed of ["", "12345", "1234567890", "98765432101", "+1 415 555 2671", "+44 9876543210", "98765abc43210"]) {
      expect(readPhone(typed), typed).toBeNull();
    }
  });

  it("shows it spaced, or masked to its last two digits", () => {
    expect(showPhone(PHONE)).toBe("+91 98765 43210");
    expect(maskPhone(PHONE)).toBe("+91 ••••• •••10");
  });
});

describe("who has it", () => {
  it("nobody by default, only the accounts listed, or everyone", () => {
    expect(phoneOpenTo("u1", ON)).toBe(false);
    expect(phoneOpenTo("u1", { ...ON, PHONE_NUMBERS: "" })).toBe(false);
    expect(phoneOpenTo("", { ...ON, PHONE_NUMBERS: "u2" })).toBe(false);
    expect(phoneOpenTo("u1", { ...ON, PHONE_NUMBERS: "u2, u1" })).toBe(true);
    expect(phoneOpenTo("u3", { ...ON, PHONE_NUMBERS: "u2, u1" })).toBe(false);
    expect(phoneOpenTo("u3", { ...ON, PHONE_NUMBERS: "everyone" })).toBe(true);
  });

  it("nobody while a code could not be sent", () => {
    for (const missing of Object.keys(ON)) {
      expect(phoneOpenTo("u1", { ...ON, PHONE_NUMBERS: "everyone", [missing]: undefined }), missing).toBe(false);
    }
  });
});

function fakes(opts: { confirmed?: boolean; refuse?: SendLimit; sent?: boolean; finish?: Finish } = {}) {
  const log: string[] = [];
  const counted: [SendLimit, string][] = [];
  const deps: PhoneDeps = {
    secret: "s",
    confirmedRecently: async () => opts.confirmed ?? true,
    allowed: async (limit, subject) => (counted.push([limit, subject]), limit !== opts.refuse),
    makeCode: () => "123456",
    keepCode: async (hash) => void log.push(`keep ${hash}`),
    finish: async (phone, hash) => (log.push(`finish ${phone} ${hash}`), opts.finish ?? "ok"),
    remove: async () => void log.push("remove"),
    send: async (phone, code) => (log.push(`send ${phone} ${code}`), opts.sent ?? true),
  };
  return { deps, log, counted };
}
const HASH = keyed("s", "u1", PHONE, "123456");

describe("sending a code", () => {
  it("keeps the code's hash, then sends the code", async () => {
    const f = fakes();
    expect(await sendCode("u1", { phone: "98765 43210" }, f.deps)).toEqual({ status: 200, body: { ok: true } });
    expect(f.log).toEqual([`keep ${HASH}`, `send ${PHONE} 123456`]);
  });

  it("not without confirming who it is", async () => {
    const f = fakes({ confirmed: false });
    expect(await sendCode("u1", { phone: PHONE }, f.deps)).toEqual({ status: 403, body: { error: "confirm_required" } });
    expect(f.log).toEqual([]);
    expect(f.counted).toEqual([]);
  });

  it("every limit stops it before anything is kept or sent", async () => {
    for (const refuse of Object.keys(SEND_LIMITS) as SendLimit[]) {
      const f = fakes({ refuse });
      const answer = await sendCode("u1", { phone: PHONE }, f.deps);
      expect(answer.status, refuse).toBe(refuse === "everyone" ? 503 : 429);
      expect(f.log, refuse).toEqual([]);
    }
  });

  it("counts the account by its id, and never hands the limiter the number", async () => {
    const f = fakes();
    await sendCode("u1", { phone: PHONE }, f.deps);
    const subject = Object.fromEntries(f.counted);
    expect(subject.account).toBe("u1");
    expect(subject.number).toBe(keyed("s", PHONE));
    expect(JSON.stringify(f.counted)).not.toContain("9876543210");
  });

  it("a second press when the button allows it is inside the gap", () => {
    expect(SEND_LIMITS.gap.seconds).toBeLessThan(30);
  });

  it("says so when WhatsApp refuses, and when it is not a number", async () => {
    expect((await sendCode("u1", { phone: PHONE }, fakes({ sent: false }).deps)).status).toBe(502);
    for (const input of [null, {}, { phone: 5 }, { phone: "+14155552671" }]) {
      const f = fakes();
      expect(await sendCode("u1", input, f.deps)).toEqual({ status: 400, body: { error: PHONE_PROBLEM } });
      expect(f.log).toEqual([]);
    }
  });

  it("codes are six digits, zeros in front included", () => {
    for (let i = 0; i < 200; i++) expect(newCode()).toMatch(/^\d{6}$/);
  });

  it("the hash changes with the account, the number, the code and the secret", () => {
    const all = [HASH, keyed("s", "u2", PHONE, "123456"), keyed("s", "u1", "+919876543211", "123456"), keyed("s", "u1", PHONE, "123457"), keyed("t", "u1", PHONE, "123456")];
    expect(new Set(all).size).toBe(5);
  });
});

describe("typing it back", () => {
  it("asks with the same hash, and answers with the number masked", async () => {
    const f = fakes();
    expect(await checkCode("u1", { phone: PHONE, code: "123 456" }, f.deps)).toEqual({ status: 200, body: { phone: "+91 ••••• •••10" } });
    expect(f.log).toEqual([`finish ${PHONE} ${HASH}`]);
  });

  it("each refusal has its own words", async () => {
    const said = new Set<unknown>();
    for (const finish of ["wrong", "expired", "spent", "full"] as const) {
      const answer = await checkCode("u1", { phone: PHONE, code: "123456" }, fakes({ finish }).deps);
      expect(answer.status, finish).toBeGreaterThanOrEqual(400);
      said.add(answer.body.error);
    }
    expect(said.size).toBe(4);
  });

  it("a short code is never counted as a try", async () => {
    const f = fakes();
    expect((await checkCode("u1", { phone: PHONE, code: "12345" }, f.deps)).status).toBe(400);
    expect(f.log).toEqual([]);
  });
});

describe("taking it off", () => {
  it("only once they have confirmed who it is", async () => {
    const no = fakes({ confirmed: false });
    expect((await removeNumber(no.deps)).status).toBe(403);
    expect(no.log).toEqual([]);
    const yes = fakes();
    expect((await removeNumber(yes.deps)).status).toBe(200);
    expect(yes.log).toEqual(["remove"]);
  });
});

describe("the message to Meta", () => {
  it("is the login template, with the code in its text and its button", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const transport = (async (url: string, init: RequestInit) => (seen.push({ url, init }), new Response("{}"))) as unknown as typeof fetch;
    expect(await sendWhatsAppCode(ON, PHONE, "123456", transport)).toEqual({ ok: true });
    expect(seen[0].url).toBe("https://graph.facebook.com/v25.0/555/messages");
    expect((seen[0].init.headers as Record<string, string>).Authorization).toBe("Bearer wa-secret");
    const body = JSON.parse(String(seen[0].init.body));
    expect(body).toMatchObject({ messaging_product: "whatsapp", to: "919876543210", type: "template" });
    expect(body.template).toEqual({
      name: "login_code",
      language: { code: "en_US" },
      components: [
        { type: "body", parameters: [{ type: "text", text: "123456" }] },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "123456" }] },
      ],
    });
  });

  it("a refusal keeps Meta's code and drops its sentence, which can hold the number", async () => {
    const refuse = (async () =>
      new Response(JSON.stringify({ error: { code: 131030, message: `${PHONE} not in allowed list` } }), { status: 400 })) as typeof fetch;
    expect(await sendWhatsAppCode(ON, PHONE, "123456", refuse)).toEqual({ ok: false, why: "400 131030" });
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    expect(await sendWhatsAppCode(ON, PHONE, "123456", down)).toEqual({ ok: false, why: "TypeError" });
  });
});

describe("the route", () => {
  const messages: string[] = [];
  beforeEach(() => {
    live.user = { id: "u1" };
    live.tokens = [];
    live.calls = [];
    live.answers = {
      second_factor_ok: { data: true, error: null },
      recently_authenticated: { data: true, error: null },
      ip_rate_limit: { data: true, error: null },
      finish_phone_code: { data: "ok", error: null },
    };
    messages.length = 0;
    for (const [k, v] of Object.entries(ON)) vi.stubEnv(k, v);
    vi.stubEnv("PHONE_NUMBERS", "u1");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://s");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    vi.stubGlobal("fetch", async (url: string) => (messages.push(url), new Response("{}")));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const req = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
    new Request("https://app/api/account/phone", { method, headers, body: body ? JSON.stringify(body) : undefined });
  const all = () => [GET(req("GET")), POST(req("POST", { phone: PHONE })), PUT(req("PUT", { phone: PHONE, code: "123456" })), DELETE(req("DELETE"))];

  it("401s a stranger", async () => {
    live.user = null;
    for (const res of await Promise.all(all())) expect(res.status).toBe(401);
    expect(live.calls).toEqual([]);
  });

  it("switched off, it says so and does nothing", async () => {
    vi.stubEnv("PHONE_NUMBERS", "");
    const [get, ...rest] = await Promise.all(all());
    expect(await get.json()).toEqual({ available: false });
    for (const res of rest) expect(res.status).toBe(404);
    expect(live.calls).toEqual([]);
    expect(messages).toEqual([]);
  });

  it("a session that owes its second step gets nowhere", async () => {
    for (const owed of [{ data: false, error: null }, { data: null, error: { code: "PT403", message: "x" } }]) {
      live.answers.second_factor_ok = owed;
      for (const res of await Promise.all(all())) expect(res.status).toBe(403);
    }
    live.answers.second_factor_ok = { data: null, error: { message: "down" } };
    for (const res of await Promise.all(all())) expect(res.status).toBe(503);
    expect(new Set(live.calls.map((c) => c.fn))).toEqual(new Set(["second_factor_ok"]));
    expect(messages).toEqual([]);
  });

  it("asks who it is as the caller, and writes with the server's key, for the caller only", async () => {
    expect((await POST(req("POST", { phone: PHONE }))).status).toBe(200);
    expect((await PUT(req("PUT", { phone: PHONE, code: "123456", user: "u2" }))).status).toBe(200);
    expect((await DELETE(req("DELETE"))).status).toBe(200);
    expect(messages).toHaveLength(1);
    const by = (fn: string) => live.calls.filter((c) => c.fn === fn);
    for (const fn of ["second_factor_ok", "recently_authenticated"]) expect(by(fn).every((c) => c.key === "cookie"), fn).toBe(true);
    expect(by("recently_authenticated")[0].args).toEqual({ p_seconds: 600 });
    for (const fn of ["start_phone_code", "finish_phone_code", "remove_account_phone"]) {
      expect(by(fn), fn).toHaveLength(1);
      expect(by(fn)[0]).toMatchObject({ key: "service-secret", args: { p_user: "u1" } });
    }
  });

  it("a database that refuses is a 503, and no code goes out", async () => {
    live.answers.start_phone_code = { data: null, error: { message: "down" } };
    expect((await POST(req("POST", { phone: PHONE }))).status).toBe(503);
    expect(messages).toEqual([]);
  });

  it("a phone's token is the only credential looked at", async () => {
    await GET(req("GET", undefined, { authorization: "Bearer tok" }));
    expect(live.tokens).toEqual(["tok"]);
    expect(live.calls.every((c) => c.key === "anon")).toBe(true);
  });

  it("answers with the number masked, and is open on the invite wall", async () => {
    live.answers.my_phone = { data: PHONE, error: null };
    expect(await (await GET(req("GET"))).json()).toEqual({ available: true, phone: "+91 ••••• •••10" });
    expect(isOpenPath(PHONE_PATH)).toBe(true);
  });
});

describe("what a client asks", () => {
  const caller = (status: number, body: unknown, token?: string) => {
    const seen: { url: string; method: string; headers: Record<string, string>; body?: string }[] = [];
    const who: PhoneCaller = {
      site: "https://s",
      token,
      transport: async (url, init) => (seen.push({ url, ...init }), { ok: status < 400, status, json: async () => body }),
    };
    return { who, seen };
  };

  it("draws nothing unless the site clearly says it is there", async () => {
    expect(await loadPhone(caller(200, { available: false }).who)).toEqual({ stage: "off" });
    expect(await loadPhone(caller(503, { error: "x" }).who)).toEqual({ stage: "off" });
    expect(await loadPhone(caller(200, null).who)).toEqual({ stage: "off" });
    expect(await loadPhone(caller(200, { available: true, phone: null }).who)).toEqual({ stage: "none" });
    expect(await loadPhone(caller(200, { available: true, phone: "+91 …" }).who)).toEqual({ stage: "on", masked: "+91 …" });
  });

  it("sends the number tidied, with the phone's token", async () => {
    const c = caller(200, { ok: true }, "tok");
    expect(await sendPhoneCode(c.who, "98765 43210")).toEqual({ ok: true, phone: PHONE, wait: 30 });
    expect(c.seen[0]).toMatchObject({ url: `https://s${PHONE_PATH}`, method: "POST", body: JSON.stringify({ phone: PHONE }) });
    expect(c.seen[0].headers.Authorization).toBe("Bearer tok");
    const bad = caller(200, {});
    expect(await sendPhoneCode(bad.who, "123")).toEqual({ ok: false, error: PHONE_PROBLEM });
    expect(bad.seen).toEqual([]);
  });

  it("turns machine words into sentences and keeps the site's own", async () => {
    const said = async (status: number, body: unknown) => {
      const got = await checkPhoneCode(caller(status, body).who, PHONE, "123456");
      return got.ok ? null : got.error;
    };
    expect(await said(403, { error: "confirm_required" })).toMatch(/^Confirm it's you/);
    expect(await said(401, { error: "unauthorized" })).toMatch(/signed out/);
    expect(await said(400, { error: "That code didn't match." })).toBe("That code didn't match.");
    expect(await said(500, null)).toMatch(/Try again/);
    const offline: PhoneCaller = { site: "", transport: async () => { throw new Error("x"); } };
    expect(await removePhone(offline)).toMatch(/Couldn't reach Hypefy/);
  });
});

// ── The website's card ────────────────────────────────────────────────────
const confirm = vi.hoisted(() => ({ ok: true, asked: 0 }));
vi.mock("@/components/auth/StepUpDialog", () => ({
  useStepUp: () => ({ requireStepUp: async () => (confirm.asked++, confirm.ok), stepUpDialog: null }),
}));
import { PhoneCard } from "@/components/settings/PhoneCard";

describe("the card in Settings", () => {
  let root: Root;
  let host: HTMLDivElement;
  let answers: Record<string, [number, unknown]>;
  let sent: string[];
  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    confirm.ok = true;
    confirm.asked = 0;
    sent = [];
    answers = { GET: [200, { available: true, phone: null }], POST: [200, { ok: true }], PUT: [200, {}], DELETE: [200, {}] };
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const method = String(init.method);
      sent.push(`${method} ${init.body ?? ""}`.trim());
      const [status, body] = answers[method];
      return new Response(JSON.stringify(body), { status });
    });
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  const draw = () => act(async () => root.render(createElement(PhoneCard)));
  const type = (value: string) =>
    act(async () => {
      const input = host.querySelector("input")!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const press = (words: string) =>
    act(async () => {
      const button = [...document.querySelectorAll("button")].reverse().find((b) => b.textContent === words);
      if (!button) throw new Error(`no "${words}" button`);
      button.click();
    });

  it("is not there while the feature is off", async () => {
    answers.GET = [200, { available: false }];
    await draw();
    expect(host.textContent).toBe("");
  });

  it("number, code, done", async () => {
    await draw();
    await type("98765 43210");
    await press("Send code");
    expect(confirm.asked).toBe(1);
    expect(host.textContent).toContain("+91 98765 43210");
    await type("123456");
    await press("Done");
    expect(sent.slice(1)).toEqual([`POST {"phone":"${PHONE}"}`, `PUT {"phone":"${PHONE}","code":"123456"}`]);
    expect(host.textContent).toContain("+91 ••••• •••10");
    expect(host.textContent).not.toContain("98765");
  });

  it("backing out of the confirmation sends nothing", async () => {
    confirm.ok = false;
    await draw();
    await type("98765 43210");
    await press("Send code");
    expect(sent).toEqual(["GET"]);
  });

  it("a wrong code says so and empties the boxes; the number is not shown as added", async () => {
    answers.PUT = [400, { error: "That code didn't match." }];
    await draw();
    await type("98765 43210");
    await press("Send code");
    await type("111111");
    await press("Done");
    expect(host.querySelector("[role=alert]")!.textContent).toBe("That code didn't match.");
    expect(host.querySelector("input")!.value).toBe("");
    expect(host.textContent).not.toContain("Verified on WhatsApp");
  });

  it("removing asks first, then confirms who it is; a refusal keeps the number", async () => {
    answers.GET = [200, { available: true, phone: "+91 ••••• •••10" }];
    answers.DELETE = [503, { error: "Something went wrong. Try again." }];
    await draw();
    await press("Remove");
    expect(sent).toEqual(["GET"]);
    await press("Remove");
    expect(confirm.asked).toBe(1);
    expect(sent).toEqual(["GET", "DELETE"]);
    expect(host.textContent).toContain("+91 ••••• •••10");
    expect(host.querySelector("[role=alert]")!.textContent).toMatch(/went wrong/);
  });
});

describe("the phone's card", () => {
  it("says what the website's says", () => {
    const { web, phone, shared } = wordDifferences(["src/components/settings/PhoneCard.tsx"], ["apps/mobile/src/settings/PhoneCard.tsx"]);
    expect(phone).toEqual([]);
    expect(web).toEqual([]);
    expect(shared).toBeGreaterThan(10);
  });
});
