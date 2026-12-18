import { describe, it, expect, vi, beforeEach } from "vitest";
import { isOpenPath } from "@/lib/invite-gate";

/**
 * GIF search from the phone (14 Dec 2026).
 *
 * The web's GIF tab asks /api/gifs, which keeps the GIPHY key on the
 * server. The phone could never ask it, for two reasons found by reading
 * the path a request takes:
 *
 *  1. The invite gate 401s every /api/ path it has not been told to open,
 *     and the phone never carries the gate cookie.
 *  2. guardApi only looked at the session cookie, and the phone has no
 *     cookie the site can read: it proves who it is with its access token,
 *     as it already does for account deletion.
 *
 * So guardApi now takes the request and accepts `Authorization: Bearer`,
 * the same rule as /api/account/delete: a bearer token, when sent, is the
 * ONLY credential considered, and the rate limit is charged to that user.
 */

const calls = {
  cookieClient: 0,
  tokenClients: [] as { headers?: Record<string, string> }[],
  getUserWith: [] as (string | undefined)[],
  rpcBy: [] as string[],
};
let tokenUser: { id: string } | null = { id: "phone-user" };
let cookieUser: { id: string } | null = null;
let rateLimited = false;

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    calls.cookieClient += 1;
    return {
      auth: { getUser: async () => ({ data: { user: cookieUser } }) },
      rpc: async () => {
        calls.rpcBy.push("cookie");
        return { error: rateLimited ? { message: "limit" } : null };
      },
    };
  },
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: (_url: string, _key: string, opts: { global?: { headers?: Record<string, string> } }) => {
    calls.tokenClients.push({ headers: opts?.global?.headers });
    return {
      auth: {
        getUser: async (jwt?: string) => {
          calls.getUserWith.push(jwt);
          return { data: { user: jwt === "good-token" ? tokenUser : null } };
        },
      },
      rpc: async () => {
        calls.rpcBy.push(`token:${opts?.global?.headers?.Authorization ?? "none"}`);
        return { error: rateLimited ? { message: "limit" } : null };
      },
    };
  },
}));

const req = (auth?: string) =>
  new Request("https://app.hypefy.chat/api/gifs", auth ? { headers: { authorization: auth } } : {});

beforeEach(() => {
  calls.cookieClient = 0;
  calls.tokenClients = [];
  calls.getUserWith = [];
  calls.rpcBy = [];
  tokenUser = { id: "phone-user" };
  cookieUser = null;
  rateLimited = false;
});

describe("guardApi accepts the phone's access token", () => {
  it("a valid bearer token passes, checked against GoTrue, with no cookie read", async () => {
    const { guardApi } = await import("@/lib/api-guard");
    expect(await guardApi("gifs", req("Bearer good-token"))).toBeNull();
    expect(calls.getUserWith).toEqual(["good-token"]);
    expect(calls.cookieClient).toBe(0);
  });

  it("the rate limit is charged to that user, by a client that carries the token", async () => {
    const { guardApi } = await import("@/lib/api-guard");
    await guardApi("gifs", req("Bearer good-token"));
    expect(calls.rpcBy).toEqual(["token:Bearer good-token"]);
  });

  it("over the limit is a 429 for a token caller too", async () => {
    rateLimited = true;
    const { guardApi } = await import("@/lib/api-guard");
    const res = await guardApi("gifs", req("Bearer good-token"));
    expect(res?.status).toBe(429);
  });

  it("a bad token is a 401, never a fall-through to a cookie that rides along", async () => {
    cookieUser = { id: "someone-with-a-cookie" };
    const { guardApi } = await import("@/lib/api-guard");
    const res = await guardApi("gifs", req("Bearer bad-token"));
    expect(res?.status).toBe(401);
    expect(calls.cookieClient).toBe(0);
    expect(calls.rpcBy).toEqual([]);
  });

  it("without a header the cookie session decides, as it always did", async () => {
    const { guardApi } = await import("@/lib/api-guard");
    expect((await guardApi("gifs", req()))?.status).toBe(401);
    cookieUser = { id: "web-user" };
    expect(await guardApi("gifs", req())).toBeNull();
    expect(await guardApi("gifs")).toBeNull();
    expect(calls.tokenClients).toEqual([]);
    expect(calls.rpcBy).toEqual(["cookie", "cookie"]);
  });
});

describe("/api/gifs hands its request to the guard", () => {
  it("so a phone's header reaches it", async () => {
    vi.resetModules();
    const seen: unknown[][] = [];
    vi.doMock("@/lib/api-guard", () => ({
      guardApi: async (...args: unknown[]) => {
        seen.push(args);
        return new Response(null, { status: 401 });
      },
    }));
    const { GET } = await import("@/app/api/gifs/route");
    const { NextRequest } = await import("next/server");
    const r = new NextRequest("https://app.hypefy.chat/api/gifs?q=hi", {
      headers: { authorization: "Bearer good-token" },
    });
    const res = await GET(r);
    expect(res.status).toBe(401);
    expect(seen).toHaveLength(1);
    expect(seen[0][0]).toBe("gifs");
    expect(seen[0][1]).toBe(r);
    vi.doUnmock("@/lib/api-guard");
  });
});

describe("the invite gate lets the phone reach /api/gifs", () => {
  it("is open, because the route answers 401 itself to anyone without a session", () => {
    expect(isOpenPath("/api/gifs")).toBe(true);
  });
  it("and only that path: its neighbours stay walled", () => {
    expect(isOpenPath("/api/gifsx")).toBe(false);
    // 18 Dec 2026: /api/music is open now too (tests/mobile-show-songs), so
    // the walled neighbour checked here is another guarded route.
    expect(isOpenPath("/api/unfurl")).toBe(false);
    expect(isOpenPath("/api/musicx")).toBe(false);
  });
});
