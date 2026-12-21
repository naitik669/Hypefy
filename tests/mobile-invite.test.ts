import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { isOpenPath } from "@/lib/invite-gate";
import {
  INVITE_FOOT,
  INVITE_TEXT,
  NO_LINK_TEXT,
  inviteRowSub,
  leftLine,
  loadInvite,
  profileShareMessage,
  ticketMessage,
  type InviteClient,
} from "../apps/mobile/src/invite/load";

/**
 * Settings → Invite friends on the phone (21 Dec 2026): the web's
 * /settings/invite. The reads are driven; the screen is read.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}
const WEB_CARD = readFileSync("src/components/growth/InviteLinkCard.tsx", "utf8");
const WEB_ROW = readFileSync("src/components/growth/InviteButton.tsx", "utf8");
const WEB_PAGE = readFileSync("src/app/(app)/settings/invite/page.tsx", "utf8");

type Reply = { data: unknown; error: unknown };
function fake(rpc: Reply, profile: Reply) {
  const steps: string[] = [];
  const c = {
    select: (s: string) => (steps.push(`select ${s}`), c),
    eq: (k: string, v: string) => (steps.push(`eq ${k}=${v}`), c),
    maybeSingle: () => Promise.resolve(profile),
  };
  const client = {
    from: (t: string) => (steps.push(`from ${t}`), c),
    rpc: (fn: string) => (steps.push(`rpc ${fn}`), Promise.resolve(rpc)),
  };
  return { client: client as unknown as InviteClient, steps };
}
const PROFILE = { data: { username: "nai", display_name: "Naitik", avatar_url: "a.jpg", avatar_hue: 40 }, error: null };

describe("loadInvite", () => {
  it("asks what the web page asks", async () => {
    const f = fake({ data: [], error: null }, PROFILE);
    await loadInvite(f.client, "u1");
    expect(f.steps).toEqual(["rpc my_invite", "from profiles", "select username, display_name, avatar_url, avatar_hue", "eq id=u1"]);
    expect(WEB_PAGE).toContain('supabase.rpc("my_invite" as never)');
    expect(WEB_PAGE).toContain('.select("username, display_name, avatar_url, avatar_hue")');
  });

  it("left is max minus uses, never below zero; who joined comes through", async () => {
    const joined = [{ username: "b", display_name: "Bea", avatar_url: null, avatar_hue: 1 }];
    const got = await loadInvite(fake({ data: [{ code: "7Q2KXV", max_uses: 5, uses: 2, joined }], error: null }, PROFILE).client, "u");
    expect(got).toEqual({ code: "7Q2KXV", left: 3, max: 5, joined, username: "nai", name: "Naitik", avatarUrl: "a.jpg", hue: 40 });
    const over = await loadInvite(fake({ data: [{ code: "C", max_uses: 5, uses: 7, joined: null }], error: null }, PROFILE).client, "u");
    expect(over.left).toBe(0);
    expect(over.joined).toEqual([]);
  });

  it("a refused my_invite is no link (the profile fallback), not a crash", async () => {
    const got = await loadInvite(fake({ data: [{ code: "C", max_uses: 5, uses: 0 }], error: { message: "no" } }, { data: null, error: { message: "x" } }).client, "u");
    expect(got).toEqual({ code: null, left: 0, max: 0, joined: [], username: null, name: null, avatarUrl: null, hue: 200 });
  });
});

describe("what is shared", () => {
  it("the ticket is the open /i/ link after the web's words", () => {
    expect(ticketMessage("7Q2KXV")).toBe(`${INVITE_TEXT} https://app.hypefy.chat/i/7Q2KXV`);
    expect(WEB_CARD).toContain(`const TEXT = "${INVITE_TEXT}";`);
    expect(isOpenPath("/i/7Q2KXV")).toBe(true);
  });

  it("the fallback is the open profile link with ?ref, or nothing without a username", () => {
    expect(profileShareMessage("a b")).toBe(`${INVITE_TEXT} https://app.hypefy.chat/u/a b?ref=a%20b`);
    expect(isOpenPath("/u/nai")).toBe(true);
    expect(profileShareMessage(null)).toBeNull();
    // Why null: the web's own fallback is gated.
    expect(isOpenPath("/setup-profile")).toBe(false);
  });

  it("the words are the web's", () => {
    expect(leftLine(3, 5)).toBe("3 of 5 invites left");
    expect(leftLine(0, 5)).toBe("All 5 invites are used. Thank you for bringing friends.");
    expect(WEB_CARD).toContain("`All ${max} invites are used. Thank you for bringing friends.`");
    expect(WEB_CARD).toContain("`${left} of ${max} invites left`");
    expect(WEB_CARD).toContain(INVITE_FOOT);
    expect(WEB_CARD).toContain(NO_LINK_TEXT);
    expect(inviteRowSub(0)).toBe("Your invite link lets five friends in");
    expect(inviteRowSub(1)).toBe("1 friend joined from your link 🎉");
    expect(inviteRowSub(3)).toBe("3 friends joined from your link 🎉");
    expect(WEB_ROW).toContain('"Your invite link lets five friends in"');
    expect(WEB_ROW).toContain('`${joined} ${joined === 1 ? "friend" : "friends"} joined from your link 🎉`');
  });
});

describe("the screens", () => {
  const screen = code("apps/mobile/app/settings/invite.tsx");
  const hub = code("apps/mobile/app/settings/index.tsx");

  it("Copy gives the formatted code; Share gives the ticket; both off when used up", () => {
    expect(screen).toContain("await Clipboard.setStringAsync(formatInviteCode(code))");
    expect(screen).toMatch(/disabled=\{view\.left === 0\}\s*onPress=\{\(\) => void share\(ticketMessage\(view\.code!\)\)\}/);
    expect(screen).toMatch(/disabled=\{view\.left === 0\}\s*onPress=\{\(\) => void copy\(view\.code!\)\}/);
  });

  it("with no link, the profile share shows only when there is a message", () => {
    expect(screen).toMatch(/\{!view\.code \? \(\s*<NoLink/);
    expect(screen).toMatch(/\{message && \(\s*<Pressable accessibilityRole="button" onPress=\{\(\) => void onShare\(message\)\}/);
  });

  it("the hub has the Friends row, counting from my_private_profile", () => {
    expect(hub).toMatch(/<SectionLabel gap=\{8\}>Friends<\/SectionLabel>[\s\S]*?router\.push\("\/settings\/invite"\)[\s\S]*?\{inviteRowSub\(joined\)\}/);
    expect(hub).toContain("setJoined(mine?.referralCount ?? 0)");
  });
});
