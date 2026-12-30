import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Target } from "@hypefy/core/share-targets";
import {
  addToShow,
  loadShareTargets,
  sendShare,
  shareChoices,
  shareLink,
  whatsappLink,
  type ShareClient,
} from "../apps/mobile/src/share/send";

/**
 * The phone's Send to sheet against the web's ShareSheet (15 Dec 2026).
 * The calls are driven through a stand-in client; the sheet's words and
 * sizes are read from the source beside the web's.
 */

type Call = { fn: string; args: Record<string, unknown> };

function fake(opts: {
  suggestions?: unknown[];
  following?: string[];
  followers?: string[];
  profiles?: unknown[];
  dmFails?: Set<string>;
  sendFails?: Set<string>;
  shotMedia?: string | null;
  showInsertErrors?: number;
} = {}) {
  const calls: Call[] = [];
  const inserts: { table: string; row: Record<string, unknown> }[] = [];
  const reads: { table: string; filters: [string, string, unknown][] }[] = [];
  let showErrors = opts.showInsertErrors ?? 0;
  const client: ShareClient = {
    rpc(fn, args) {
      calls.push({ fn, args });
      if (fn === "share_suggestions") return Promise.resolve({ data: opts.suggestions ?? [], error: null });
      if (fn === "get_or_create_dm") {
        const other = args.p_other as string;
        return Promise.resolve(opts.dmFails?.has(other) ? { data: null, error: { message: "no" } } : { data: `c-${other}`, error: null });
      }
      if (fn === "send_message") {
        const conv = args.p_conversation_id as string;
        return Promise.resolve(opts.sendFails?.has(conv) ? { data: null, error: { message: "no" } } : { data: "m", error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
    from(table) {
      const filters: [string, string, unknown][] = [];
      reads.push({ table, filters });
      const result = () => {
        if (table === "follows") {
          const by = filters.find((f) => f[0] === "eq")?.[1];
          if (by === "follower_id") return { data: (opts.following ?? []).map((id) => ({ following_id: id })), error: null };
          return { data: (opts.followers ?? []).map((id) => ({ follower_id: id })), error: null };
        }
        if (table === "profiles") return { data: opts.profiles ?? [], error: null };
        if (table === "shots") return { data: opts.shotMedia === undefined ? null : { media_url: opts.shotMedia }, error: null };
        return { data: null, error: null };
      };
      const q = {
        eq: (c: string, v: unknown) => (filters.push(["eq", c, v]), q),
        in: (c: string, v: unknown) => (filters.push(["in", c, v]), q),
        limit: () => q,
        maybeSingle: () => Promise.resolve(result()),
        then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, bad),
      };
      return {
        select: () => q as never,
        insert: (row: Record<string, unknown>) => {
          inserts.push({ table, row });
          if (table === "shows" && showErrors > 0) {
            showErrors--;
            return Promise.resolve({ data: null, error: { message: "column" } });
          }
          return Promise.resolve({ data: null, error: null });
        },
      };
    },
  };
  return { client, calls, inserts, reads };
}

const person = (id: string, extra: Partial<Target> = {}): Target => ({
  key: `u:${id}`,
  kind: "person",
  id,
  name: id,
  username: id,
  avatar_hue: 1,
  avatar_url: null,
  ...extra,
});
const group = (id: string): Target => ({ ...person(id), key: `g:${id}`, kind: "group", members: 3 });

describe("who is offered", () => {
  it("suggestions keep their rank and kind; people you follow are searchable, mutuals first", async () => {
    const f = fake({
      suggestions: [
        { kind: "group", id: "g1", name: null, username: null, avatar_hue: 1, avatar_url: null, members: 4 },
        { kind: "person", id: "a", name: "Ana", username: "ana", avatar_hue: 2, avatar_url: null, members: null },
      ],
      following: ["x", "y", "me"],
      followers: ["y"],
      profiles: [
        { id: "x", display_name: "Xi", username: "xi", avatar_hue: 3, avatar_url: null },
        { id: "y", display_name: null, username: "yo", avatar_hue: 4, avatar_url: null },
      ],
    });
    const { targets, pool } = await loadShareTargets(f.client, "me");
    expect(targets.map((t) => [t.key, t.name])).toEqual([["g:g1", "Group"], ["u:a", "Ana"]]);
    expect(f.calls[0]).toEqual({ fn: "share_suggestions", args: { p_limit: 40 } });
    // y follows back, so comes first; you are never offered to yourself.
    expect(pool.map((p) => p.key)).toEqual(["u:y", "u:x"]);
    const ids = f.reads.find((r) => r.table === "profiles")!.filters.find((x) => x[0] === "in")![2] as string[];
    expect(ids).not.toContain("me");
    expect(f.reads.find((r) => r.table === "profiles")!.filters).toContainEqual(["eq", "profile_completed", true]);
  });

  it("a search reaches everyone once; no search is suggestions then follows while thin", () => {
    const targets = [person("ana"), person("bo")];
    const pool = [person("bo"), person("cy", { name: "Cyrus" })];
    expect(shareChoices(targets, pool, "").filtered.map((t) => [t.key, !!t.filler])).toEqual([
      ["u:ana", false],
      ["u:bo", false],
      ["u:cy", true],
    ]);
    expect(shareChoices(targets, pool, " CYR ").filtered.map((t) => t.key)).toEqual(["u:cy"]);
    expect(shareChoices(targets, pool, "").everyone).toHaveLength(3);
  });
});

describe("sending", () => {
  it("a person's chat is found or made, a group is already one, and the note follows as its own message", async () => {
    const f = fake();
    const out = await sendShare(f.client, { kind: "post", id: "p1", picked: [person("a"), group("g1")], note: "  look ", imageCount: 3, slide: 2 });
    expect(out.sent).toBe(2);
    expect(out.failed).toBe(0);
    // Where each one landed, for the toast after the sheet closes.
    expect(out.landings).toEqual([
      { name: "a", conversationId: "c-a" },
      { name: "g1", conversationId: "g1" },
    ]);
    expect(f.calls.filter((c) => c.fn === "get_or_create_dm").map((c) => c.args)).toEqual([{ p_other: "a" }]);
    const sends = f.calls.filter((c) => c.fn === "send_message");
    expect(sends).toContainEqual({ fn: "send_message", args: { p_conversation_id: "c-a", p_kind: "post", p_post_id: "p1", p_metadata: { slide: 2 } } });
    expect(sends).toContainEqual({ fn: "send_message", args: { p_conversation_id: "g1", p_kind: "post", p_post_id: "p1", p_metadata: { slide: 2 } } });
    expect(sends).toContainEqual({ fn: "send_message", args: { p_conversation_id: "c-a", p_body: "look", p_kind: "text" } });
    // The note goes after the post in the same chat.
    const a = sends.filter((c) => c.args.p_conversation_id === "c-a").map((c) => c.args.p_kind);
    expect(a).toEqual(["post", "text"]);
  });

  it("a Shot goes as a Shot, with no slide", async () => {
    const f = fake();
    await sendShare(f.client, { kind: "shot", id: "s1", picked: [group("g1")], note: "", imageCount: 0, slide: 0 });
    expect(f.calls.filter((c) => c.fn === "send_message").map((c) => c.args)).toEqual([
      { p_conversation_id: "g1", p_kind: "shot", p_shot_id: "s1" },
    ]);
  });

  it("each recipient on its own: a failure is counted, and only a delivered share is recorded", async () => {
    const f = fake({ dmFails: new Set(["b"]), sendFails: new Set(["c-c"]) });
    const out = await sendShare(f.client, { kind: "post", id: "p1", picked: [person("a"), person("b"), person("c")], note: "hi", imageCount: 1, slide: 0 });
    expect(out.sent).toBe(1);
    expect(out.failed).toBe(2);
    expect(out.landings).toEqual([
      { name: "a", conversationId: "c-a" },
      { name: "b", conversationId: null },
      { name: "c", conversationId: null },
    ]);
    expect(f.calls.filter((c) => c.fn === "record_share").map((c) => c.args)).toEqual([
      { p_target_type: "post", p_target_id: "p1", p_destination: "dm" },
    ]);
    // No note where the post itself did not go.
    expect(f.calls.filter((c) => c.fn === "send_message" && c.args.p_kind === "text").map((c) => c.args.p_conversation_id)).toEqual(["c-a"]);
  });

  /**
   * 30 Dec 2026: the sheet reports nothing itself any more. It closes on
   * send, and one toast — built from the same shareReport on both clients —
   * says who it reached, who it missed, and what to do about it. The old
   * "Sent to 1 of 3." lived inside the sheet, which is the thing that has
   * gone, so the words are now asserted against shareReport itself
   * (tests/share-report.test.ts) and only the wiring is read here.
   */
  it("both clients report a send through shareReport, after the sheet has closed", () => {
    const web = readFileSync("src/components/feed/ShareSheet.tsx", "utf8");
    const phone = readFileSync("apps/mobile/src/share/ShareSheet.tsx", "utf8");
    for (const source of [web, phone]) {
      expect(source).toContain("shareReport(");
      // Nothing left that says a send failed while the sheet is still up.
      expect(source).not.toContain("Couldn't send. Try again.");
      expect(source).not.toMatch(/Sent to \$\{[^}]*\} of /);
    }
    // The sheet goes first, then the toast: report runs after close().
    expect(web.indexOf("onClose();\n      report(results);")).toBeGreaterThan(0);
    expect(phone.indexOf("close();\n      report(landings);")).toBeGreaterThan(0);
  });

  it("links are the web's", () => {
    expect(shareLink("post", "p1")).toBe("https://app.hypefy.chat/p/p1");
    expect(shareLink("shot", "s1")).toBe("https://app.hypefy.chat/shots/s1");
    expect(whatsappLink("post", "p1")).toBe(`https://wa.me/?text=${encodeURIComponent("https://app.hypefy.chat/p/p1")}`);
  });
});

describe("Add to Show", () => {
  it("a post's chosen photo, linked to the post, and recorded", async () => {
    const f = fake();
    expect(await addToShow(f.client, { userId: "me", kind: "post", id: "p1", imageUrls: ["a", "b"], slide: 1 })).toEqual({ ok: true });
    expect(f.inserts).toEqual([{ table: "shows", row: { user_id: "me", media_url: "b", linked_post_id: "p1" } }]);
    expect(f.calls).toContainEqual({ fn: "record_share", args: { p_target_type: "post", p_target_id: "p1", p_destination: "show" } });
  });

  it("tries again without the link when the column is refused, as the web does", async () => {
    const f = fake({ showInsertErrors: 1 });
    expect(await addToShow(f.client, { userId: "me", kind: "post", id: "p1", imageUrls: ["a"], slide: 0 })).toEqual({ ok: true });
    expect(f.inserts[1].row).toEqual({ user_id: "me", media_url: "a" });
  });

  it("a post with no photo says so and writes nothing", async () => {
    const f = fake();
    expect(await addToShow(f.client, { userId: "me", kind: "post", id: "p1", imageUrls: [""], slide: 0 })).toEqual({ error: "That post has no image to share." });
    expect(f.inserts).toHaveLength(0);
    expect(f.calls.some((c) => c.fn === "record_share")).toBe(false);
  });

  it("a Shot's clip; a refused insert is not recorded as a share", async () => {
    const ok = fake({ shotMedia: "clip.mp4" });
    expect(await addToShow(ok.client, { userId: "me", kind: "shot", id: "s1", imageUrls: [], slide: 0 })).toEqual({ ok: true });
    expect(ok.inserts).toEqual([{ table: "shows", row: { user_id: "me", media_url: "clip.mp4" } }]);
    const bad = fake({ shotMedia: "clip.mp4", showInsertErrors: 1 });
    expect(await addToShow(bad.client, { userId: "me", kind: "shot", id: "s1", imageUrls: [], slide: 0 })).toEqual({ error: "Couldn't add to your Show." });
    expect(bad.calls.some((c) => c.fn === "record_share")).toBe(false);
  });
});

/** Source with comments and imports gone, so neither can satisfy a check. */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "{}")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

describe("the sheet is the web's", () => {
  const PHONE = code("apps/mobile/src/share/ShareSheet.tsx");
  const WEB = code("src/components/feed/ShareSheet.tsx");

  it("the words", () => {
    for (const words of [
      "Which photo goes to your Show?",
      "People you follow",
      "Follow people or interact with posts to build your circle.",
      "Nobody by that name.",
      "Add this one to your Show",
      "Added to your Show",
    ]) {
      expect(WEB).toContain(words);
      expect(PHONE).toContain(words);
    }
    expect(PHONE).toMatch(/<Text style=\{styles\.title\}>Send to<\/Text>/);
    expect(PHONE).toMatch(/placeholder="Add a message…"[\s\S]{0,80}maxLength=\{500\}/);
    expect(WEB).toMatch(/placeholder="Add a message…"\s*maxLength=\{500\}/);
  });

  it("the actions row: Copy link, Add to Show, WhatsApp, More, in that order", () => {
    const row = PHONE.slice(PHONE.indexOf("<ScrollView horizontal"), PHONE.indexOf("</ScrollView>", PHONE.indexOf("<ScrollView horizontal")));
    const at = ['"Copy link"', '"Add to Show"', 'label="WhatsApp"', 'label="More"'].map((w) => row.indexOf(w));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("More is the phone's own sheet, and only a completed share is recorded", () => {
    const fn = PHONE.slice(PHONE.indexOf("async function shareElsewhere"), PHONE.indexOf("async function toShow"));
    expect(fn).toMatch(/if \(result\.action === Share\.sharedAction\) void noteShare\(supabase as never, kind, id, "native"\);/);
  });

  it("a multi-photo post asks which photo before Add to Show", () => {
    const fn = PHONE.slice(PHONE.indexOf("function addToShowPressed"), PHONE.indexOf("async function send()"));
    expect(fn).toMatch(/if \(kind === "post" && imageUrls\.length > 1\) \{\s*setChoosingPhoto\(true\);\s*return;\s*\}/);
    expect(WEB).toMatch(/if \(targetType === "post" && \(imageUrls\?\.length \?\? 0\) > 1\) \{\s*setPicking\(true\);/);
  });

  it("faces 76 three across, and the sheet closes whatever the send did", () => {
    expect(WEB).toMatch(/size=\{76\}/);
    expect(PHONE).toMatch(/const FACE = 76;/);
    expect(PHONE).toMatch(/size=\{76\}/);
    expect(PHONE).toMatch(/cell: \{ width: "33\.333%"/);
    // 30 Dec 2026: no early return on a failure — the sheet goes either way
    // and the toast carries what happened.
    const fn = PHONE.slice(PHONE.indexOf("async function send()"), PHONE.indexOf("const safe ="));
    expect(fn).not.toMatch(/say\(/);
    expect(fn).toMatch(/close\(\);\s*report\(landings\);/);
  });
});
