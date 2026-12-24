import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  AUTO_DELETE_OPTIONS,
  INFO_CONVERSATION_COLUMNS,
  INFO_MEMBER_COLUMNS,
  INFO_WORDS,
  addMember,
  autoDeleteFrom,
  blockPerson,
  loadChatInfo,
  loadNicknames,
  muteChat,
  removeMember,
  renameGroup,
  renameShared,
  searchKnown,
  setAutoDelete,
  setMemberRole,
  toggleScreenshotAlert,
  toggleVanish,
} from "../apps/mobile/src/messages/info";

/**
 * A chat's info page on the phone (21 Dec 2026): the web's
 * ConversationInfo. The reads and writes are driven; the screen is read.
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

const WEB = readFileSync("src/components/messages/ConversationInfo.tsx", "utf8");
const WEB_PAGE = readFileSync("src/app/(app)/messages/[threadId]/info/page.tsx", "utf8");

type Reply = { data: unknown; error: unknown };

/** A Supabase-shaped fake: tables answer from queues, every step is written down. */
function fake(replies: Record<string, Reply[]> = {}, rpcReply: Reply = { data: null, error: null }) {
  const steps: string[] = [];
  const chain = (table: string) => {
    const take = () => Promise.resolve(replies[table]?.shift() ?? { data: null, error: null });
    const c = {
      select: (s: string) => (steps.push(`${table} select ${s}`), c),
      eq: (k: string, v: string) => (steps.push(`${table} ${k}=${v}`), c),
      in: (k: string, v: string[]) => (steps.push(`${table} ${k} in ${v.join(",")}`), c),
      or: (f: string) => (steps.push(`${table} or ${f}`), c),
      limit: (n: number) => (steps.push(`${table} limit ${n}`), c),
      update: (row: Record<string, unknown>) => (steps.push(`${table} update ${JSON.stringify(row)}`), c),
      maybeSingle: () => take(),
      then: (ok: (r: Reply) => unknown, bad?: (e: unknown) => unknown) => take().then(ok, bad),
    };
    return c;
  };
  const client = {
    from: (t: string) => chain(t),
    rpc: (fn: string, args: Record<string, unknown>) => (steps.push(`rpc ${fn} ${JSON.stringify(args)}`), Promise.resolve(rpcReply)),
  };
  return { client: client as never, steps };
}

const person = (id: string, name: string | null, username: string | null = null) => ({
  id,
  display_name: name,
  username,
  avatar_hue: 10,
  avatar_url: null,
});

describe("the web's reads and words", () => {
  it("asks what the web page asks", () => {
    expect(WEB_PAGE).toContain(`"${INFO_MEMBER_COLUMNS}"`.replace(/"/g, "").length > 0 ? INFO_MEMBER_COLUMNS : "x");
    expect(WEB_PAGE.replace(/\s+/g, " ")).toContain(`"${INFO_MEMBER_COLUMNS}"`);
    expect(WEB_PAGE).toContain(`"${INFO_CONVERSATION_COLUMNS}"`);
  });

  it("every sentence is the web's", () => {
    for (const w of Object.values(INFO_WORDS)) expect(WEB).toContain(w);
  });

  it("the timer's choices are the web's", () => {
    for (const o of AUTO_DELETE_OPTIONS) expect(WEB).toContain(`{ label: "${o.label}", value: ${o.value === null ? "null" : `"${o.value}"`} }`);
  });

  it("a stored interval reads as its option", () => {
    expect(autoDeleteFrom("24:00:00")).toBe("24 hours");
    expect(autoDeleteFrom("7 days")).toBe("7 days");
    expect(autoDeleteFrom("30 days")).toBe("30 days");
    expect(autoDeleteFrom(null)).toBeNull();
    expect(autoDeleteFrom("1 year")).toBeNull();
  });
});

describe("loadChatInfo", () => {
  it("a DM: the other person is the title, the face and the peer", async () => {
    const f = fake({
      conversation_members: [
        {
          data: [
            { user_id: "me", role: "member", muted_at: "2026-01-01", profiles: person("me", "Me") },
            { user_id: "ana", role: "member", muted_at: null, profiles: [{ ...person("ana", null, "ana"), avatar_url: "https://x/a.jpg" }] },
          ],
          error: null,
        },
      ],
      conversations: [{ data: { type: "direct", title: null, vanish_mode: true, auto_delete_after: "7 days", screenshot_alert_at: null }, error: null }],
    });
    const info = await loadChatInfo(f.client, "c1", "me");
    expect(info).toMatchObject({
      isGroup: false,
      title: "ana",
      avatarUrl: "https://x/a.jpg",
      peer: { id: "ana", username: "ana", hue: 10 },
      myRole: "member",
      muted: true,
      vanishMode: true,
      autoDelete: "7 days",
      screenshotAlert: false,
    });
    expect(info!.members.map((m) => m.id)).toEqual(["me", "ana"]);
    expect(f.steps).toEqual(expect.arrayContaining(["conversation_members conversation_id=c1", "conversations id=c1"]));
  });

  it("a group with no title is named after its first three others", async () => {
    const f = fake({
      conversation_members: [
        {
          data: [
            { user_id: "me", role: "admin", muted_at: null, profiles: person("me", "Me") },
            { user_id: "a", role: null, muted_at: null, profiles: person("a", "A") },
            { user_id: "b", role: null, muted_at: null, profiles: person("b", "B") },
            { user_id: "c", role: null, muted_at: null, profiles: person("c", "C") },
            { user_id: "d", role: null, muted_at: null, profiles: person("d", "D") },
          ],
          error: null,
        },
      ],
      conversations: [{ data: { type: "group", title: "", avatar_url: "https://x/g.jpg", screenshot_alert_at: "t" }, error: null }],
    });
    const info = await loadChatInfo(f.client, "c1", "me");
    expect(info).toMatchObject({ isGroup: true, title: "A, B, C", avatarUrl: "https://x/g.jpg", myRole: "admin", screenshotAlert: true });
    expect(info!.members.find((m) => m.id === "a")!.role).toBe("member");
  });

  it("not a member: null", async () => {
    const f = fake({ conversation_members: [{ data: [{ user_id: "x", role: null, muted_at: null, profiles: person("x", "X") }], error: null }] });
    expect(await loadChatInfo(f.client, "c1", "me")).toBeNull();
    expect(await loadChatInfo(fake().client, "c1", "me")).toBeNull();
  });
});

describe("the writes", () => {
  it("mute asks for its row back, and zero rows is a failure", async () => {
    const yes = fake({ conversation_members: [{ data: [{ conversation_id: "c1" }], error: null }] });
    expect(await muteChat(yes.client, "c1", "me", true, () => "NOW")).toBe(true);
    expect(yes.steps).toEqual([
      'conversation_members update {"muted_at":"NOW"}',
      "conversation_members conversation_id=c1",
      "conversation_members user_id=me",
      "conversation_members select conversation_id",
    ]);
    expect(await muteChat(fake({ conversation_members: [{ data: [], error: null }] }).client, "c1", "me", false)).toBe(false);
    expect(await muteChat(fake({ conversation_members: [{ data: null, error: { message: "x" } }] }).client, "c1", "me", false)).toBe(false);
    const off = fake({ conversation_members: [{ data: [{}], error: null }] });
    await muteChat(off.client, "c1", "me", false);
    expect(off.steps[0]).toBe('conversation_members update {"muted_at":null}');
  });

  it("each RPC is the web's, with the web's arguments", async () => {
    const f = fake();
    await renameGroup(f.client, "c", "  New  ");
    await setAutoDelete(f.client, "c", "7 days");
    await setAutoDelete(f.client, "c", null);
    await toggleVanish(f.client, "c");
    await toggleScreenshotAlert(f.client, "c");
    await addMember(f.client, "c", "u");
    await setMemberRole(f.client, "c", "u", "admin");
    await removeMember(f.client, "c", "u");
    await blockPerson(f.client, "u");
    await renameShared(f.client, "c", "u", "  Spidey   Man ");
    expect(f.steps).toEqual([
      'rpc update_conversation {"p_conversation_id":"c","p_title":"New"}',
      'rpc set_auto_delete {"p_conversation_id":"c","p_after":"7 days"}',
      'rpc set_auto_delete {"p_conversation_id":"c","p_after":null}',
      'rpc toggle_vanish_mode {"p_conversation_id":"c"}',
      'rpc toggle_screenshot_alert {"p_conversation_id":"c"}',
      'rpc add_conversation_member {"p_conversation_id":"c","p_user_id":"u"}',
      'rpc set_member_role {"p_conversation_id":"c","p_user_id":"u","p_role":"admin"}',
      'rpc remove_conversation_member {"p_conversation_id":"c","p_user_id":"u"}',
      'rpc block_user {"p_blocked":"u"}',
      'rpc set_shared_nickname {"p_conversation_id":"c","p_subject_id":"u","p_nickname":"Spidey Man"}',
    ]);
    for (const w of ["update_conversation", "set_auto_delete", "toggle_vanish_mode", "toggle_screenshot_alert", "add_conversation_member", "set_member_role", "remove_conversation_member", "block_user"]) {
      expect(WEB).toContain(`"${w}"`);
    }
  });

  it("an RPC error is a failure", async () => {
    const f = fake({}, { data: null, error: { message: "no" } });
    expect(await toggleVanish(f.client, "c")).toBe(false);
    expect(await removeMember(f.client, "c", "u")).toBe(false);
    expect(await renameShared(f.client, "c", "u", "x")).toBe(false);
    expect(await toggleVanish(fake().client, "c")).toBe(true);
  });
});

describe("searchKnown", () => {
  it("only people you follow or who follow you, not you, not members, at most 15", async () => {
    const f = fake({
      follows: [
        { data: [{ following_id: "a" }, { following_id: "me" }], error: null },
        { data: [{ follower_id: "b" }, { follower_id: "m1" }], error: null },
      ],
      profiles: [{ data: [person("a", "Ana", "ana"), person("m1", "Member")], error: null }],
    });
    const got = await searchKnown(f.client, "me", " an ", new Set(["m1"]));
    expect(got).toEqual([{ id: "a", name: "Ana", username: "ana", hue: 10, avatarUrl: null }]);
    expect(f.steps).toEqual(
      expect.arrayContaining(["follows follower_id=me", "follows following_id=me", "profiles id in a,b,m1", "profiles or username.ilike.%an%,display_name.ilike.%an%", "profiles limit 15"]),
    );
    expect(f.steps.some((s) => s.includes("id in") && s.includes("me"))).toBe(false);
  });

  it("an empty term, or nobody known, asks nothing more", async () => {
    const f = fake();
    expect(await searchKnown(f.client, "me", "  ", new Set())).toEqual([]);
    expect(f.steps).toEqual([]);
    const g = fake({ follows: [{ data: [], error: null }, { data: [], error: null }] });
    expect(await searchKnown(g.client, "me", "x", new Set())).toEqual([]);
    expect(g.steps.some((s) => s.startsWith("profiles"))).toBe(false);
  });
});

describe("loadNicknames", () => {
  it("reads the private and the shared table, as the web's hook", async () => {
    const f = fake({
      conversation_nicknames: [{ data: [{ subject_id: "a", nickname: "Mine" }], error: null }],
      conversation_display_names: [{ data: [{ subject_id: "a", nickname: "Ours" }, { subject_id: "b", nickname: "B!" }], error: null }],
    });
    expect(await loadNicknames(f.client, "c")).toEqual({ personal: { a: "Mine" }, shared: { a: "Ours", b: "B!" } });
  });
});

describe("the screen", () => {
  const page = code("apps/mobile/app/chat-info/[id].tsx");

  it("only an admin renames the group or adds people; anyone names anyone", () => {
    expect(page).toMatch(/\{chat\.isGroup && isAdmin && \(\s*<Pressable accessibilityRole="button" accessibilityLabel="Rename group"/);
    // Since the Chat theme action (24 Dec) the actions row is everyone's; Add people inside it stays an admin's.
    expect(page).toMatch(/\{chat\.isGroup && isAdmin && \(\s*<Pressable\s+accessibilityRole="button"\s+onPress=\{\(\) => \{\s*setSection\("members"\);\s*setAdding\(true\);/);
    expect(page).toMatch(/\{isAdmin && m\.id !== me && \(/);
    expect(page).toMatch(/onPress=\{\(\) => setNaming\(m\.id\)\}/);
  });

  it("turning the timer on asks first; turning it off doesn't", () => {
    expect(page).toMatch(/if \(!value\) void go\(\);\s*else\s*Alert\.alert\(`Delete messages after \$\{value\}\?`, INFO_WORDS\.autoDeleteBody/);
  });

  it("a failed switch is put back", () => {
    expect(page).toMatch(/if \(!done\) setInfo\(\(i\) => \(i \? \{ \.\.\.i, \[field\]: !next \} : i\)\);/);
    expect(page).toMatch(/setInfo\(\(i\) => \(i \? \{ \.\.\.i, muted: !next \} : i\)\);\s*say\(INFO_WORDS\.muteFailed/);
    expect(page).toMatch(/const prev = chat\.autoDelete;[\s\S]*?if \(!done\) setInfo\(\(i\) => \(i \? \{ \.\.\.i, autoDelete: prev \} : i\)\);/);
  });

  it("a nickname shows at once and goes back if refused", () => {
    expect(page).toMatch(/void renameShared\([\s\S]*?if \(stuck\) return;[\s\S]*?say\(INFO_WORDS\.nicknameFailed, "error"\)/);
  });

  it("the nickname sheet edits the shared name, not the merged one", () => {
    expect(page).toContain("current={shared[namingMember.id] ?? \"\"}");
  });

  it("a DM is reported as the person, a group as the group", () => {
    expect(page).toMatch(/<SafetyMenu\s+open=\{report\}\s+onClose=\{\(\) => setReport\(false\)\}\s+startAt="report"/);
    expect(page).toMatch(/type: chat\.isGroup \? "conversation" : "profile",\s*id: chat\.isGroup \? conversationId : \(chat\.peer\?\.id \?\? conversationId\)/);
  });
});
