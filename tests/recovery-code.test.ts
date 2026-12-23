import { describe, it, expect, vi, beforeEach } from "vitest";
import { tidyRecoveryCode } from "@hypefy/core/recovery-code";
import { spendRecoveryCode } from "../apps/mobile/src/auth/second-factor";
import { wordDifferences } from "./helpers/screen-words";

/**
 * Backup codes (23 Dec 2026). Two defects: a code typed without its hyphen
 * was refused, though 0063 says that should not matter, and the phone could
 * not spend one at all, because the route knew only the website's cookie.
 */

const spent: string[] = [];
const deleted: string[] = [];
const asked: { bearer: string | null; cookie: boolean } = { bearer: null, cookie: false };
let cookieUser: { id: string } | null = null;

/** Someone's own client: who they are, and the function that knows one code. */
const own = (user: { id: string } | null) => ({
  auth: { getUser: async (token?: string) => ({ data: { user: token === "bad" ? null : user } }) },
  rpc: async (fn: string, args?: { p_code: string }) => {
    if (fn !== "verify_mfa_recovery_code") return { data: null, error: null };
    spent.push(args!.p_code);
    return { data: args!.p_code === "ab12c-3de45", error: null };
  },
});

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    asked.cookie = true;
    return own(cookieUser);
  },
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: (_url: string, key: string, options?: { global?: { headers?: Record<string, string> } }) => {
    if (key === "service") {
      return {
        rpc: async (fn: string, args: { p_user: string }) => (deleted.push(`${args.p_user}/${fn}`), { data: null, error: null }),
        auth: {
          admin: {
            mfa: {
              listFactors: async () => ({ data: { factors: [{ id: "f1" }] }, error: null }),
              deleteFactor: async ({ id, userId }: { id: string; userId: string }) => (deleted.push(`${userId}/${id}`), { error: null }),
            },
          },
        },
      };
    }
    asked.bearer = options?.global?.headers?.Authorization ?? null;
    return own({ id: "phone-user" });
  },
}));

const post = async (code: string, headers: Record<string, string> = {}) => {
  const { POST } = await import("@/app/api/mfa/recover/route");
  return POST(new Request("http://x/api/mfa/recover", { method: "POST", headers, body: JSON.stringify({ code }) }));
};

beforeEach(() => {
  spent.length = 0;
  deleted.length = 0;
  asked.bearer = null;
  asked.cookie = false;
  cookieUser = { id: "web-user" };
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://db");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service");
});

describe("a code is read the way people retype it", () => {
  it("with or without its hyphen, spaced, or in capitals", () => {
    for (const typed of ["ab12c-3de45", "ab12c3de45", " AB12C 3DE45 ", "ab12c–3de45"]) {
      expect(tidyRecoveryCode(typed), typed).toBe("ab12c-3de45");
    }
  });

  it("something that is not a code is left for the database to refuse", () => {
    expect(tidyRecoveryCode(" hello ")).toBe("hello");
    expect(tidyRecoveryCode("   ")).toBe("");
  });

  it("the site checks the tidied code and turns two-factor off", async () => {
    expect((await post("AB12C3DE45")).status).toBe(200);
    expect(spent).toEqual(["ab12c-3de45"]);
    expect(deleted).toEqual(["web-user/f1", "web-user/clear_email_step"]);
  });

  it("a wrong code removes nothing", async () => {
    expect((await post("00000-00000")).status).toBe(400);
    expect(deleted).toEqual([]);
  });
});

describe("the phone spends one with its own sign-in", () => {
  it("a bearer token is who they are, for the code and for the factor", async () => {
    const res = await post("ab12c-3de45", { authorization: "Bearer good" });
    expect(res.status).toBe(200);
    expect(asked).toEqual({ bearer: "Bearer good", cookie: false });
    expect(deleted).toEqual(["phone-user/f1", "phone-user/clear_email_step"]);
  });

  it("a bad token is refused, never swapped for a cookie that rode along", async () => {
    expect((await post("ab12c-3de45", { authorization: "Bearer bad" })).status).toBe(401);
    expect(asked.cookie).toBe(false);
    expect(spent).toEqual([]);
  });

  it("nobody signed in at all is refused", async () => {
    cookieUser = null;
    expect((await post("ab12c-3de45")).status).toBe(401);
  });
});

describe("the phone's side", () => {
  const answer = (ok: boolean, body: unknown) => {
    const calls: { url: string; init: { method: string; headers: Record<string, string>; body: string } }[] = [];
    return { calls, transport: async (url: string, init: (typeof calls)[number]["init"]) => (calls.push({ url, init }), { ok, json: async () => body }) };
  };

  it("sends the code to the site as this person", async () => {
    const { calls, transport } = answer(true, { ok: true });
    expect(await spendRecoveryCode(transport, "https://site", "tok", " ab12c-3de45 ")).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://site/api/mfa/recover");
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.headers.Authorization).toBe("Bearer tok");
    expect(JSON.parse(calls[0].init.body)).toEqual({ code: "ab12c-3de45" });
  });

  it("says the site's own words when it is refused, and something when there are none", async () => {
    const no = answer(false, { error: "That code isn't valid, or it has already been used." });
    expect(await spendRecoveryCode(no.transport, "https://site", "tok", "x")).toEqual({
      ok: false,
      error: "That code isn't valid, or it has already been used.",
    });
    const offline = async () => Promise.reject(new Error("network"));
    expect(await spendRecoveryCode(offline, "https://site", "tok", "x")).toEqual({ ok: false, error: "Couldn't use that code." });
  });

  it("without a code or a session, nothing is sent", async () => {
    const { calls, transport } = answer(true, {});
    expect((await spendRecoveryCode(transport, "https://site", "tok", "  ")).ok).toBe(false);
    expect((await spendRecoveryCode(transport, "https://site", null, "ab12c-3de45")).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("the two code screens say the same things", () => {
    // "Enter" on the web is the key, not a word.
    const diff = wordDifferences(["src/components/auth/Verify2faCard.tsx"], ["apps/mobile/app/verify-2fa.tsx", "apps/mobile/src/auth/second-factor.ts"]);
    expect(diff.web.filter((w) => !["Enter"].includes(w))).toEqual([]);
    expect(diff.shared).toBeGreaterThan(9);
  });
});
