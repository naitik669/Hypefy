// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/*
 * A shared Show must open signed out (9 Dec 2026, link previews): the chat
 * app that unfurls it has no session. Before this, /shows/<id> sent every
 * signed-out visitor to /onboarding, so a Show's link unfurled as the
 * landing page. Driven through the real session middleware, signed out.
 */
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: null }, error: null }) },
  }),
}));

const ID = "3f2b8c1e-9d4a-4e6b-8a7c-1b2c3d4e5f60";

async function visit(path: string) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://placeholder.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "placeholder";
  const { updateSession } = await import("@/lib/supabase/middleware");
  const res = await updateSession(new NextRequest(new URL(`https://app.hypefy.chat${path}`)));
  return res.headers.get("location");
}

describe("signed out, the session middleware", () => {
  it("lets a single Show and its preview picture through", async () => {
    expect(await visit(`/shows/${ID}`)).toBeNull();
    expect(await visit(`/shows/${ID}/opengraph-image-n6o6am`)).toBeNull();
  });

  it("still sends the rest of /shows to the landing", async () => {
    for (const p of ["/shows", "/shows/add", "/shows/collab/x", `/shows/${ID}/answers`]) {
      expect([p, await visit(p)]).toEqual([p, "https://app.hypefy.chat/onboarding"]);
    }
  });
});
