import { describe, it, expect, vi } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import type { ActivityPrefs } from "../packages/core/src/activity-prefs";
import {
  loadPrivacy,
  savePrivacy,
  loadBlocked,
  unblock,
  loadMuted,
  unmute,
  loadNotifPrefs,
  saveLevel,
  saveMessages,
  withLevel,
  loadTopics,
  unfollowTopic,
  pushStored,
  pushFailureWords,
  LEVEL_ITEMS,
  PRIVACY_COLUMNS,
} from "../apps/mobile/src/settings/prefs";
import { SETTINGS_ROWS, NOT_YET } from "../apps/mobile/src/settings/rows";
import { NOTICE_MS } from "../apps/mobile/src/settings/notice";

/**
 * Settings on the phone against the web's (15 Dec parity pass): the hub's
 * General rows, Privacy, Notifications and Topics you follow. The loaders
 * take their client, so they are driven; only words, sizes and wiring are
 * read as source.
 */

const WEB_HUB = "src/app/(app)/settings/page.tsx";
const WEB_PRIVACY = "src/components/settings/PrivacySettings.tsx";
const WEB_PRIVACY_PAGE = "src/app/(app)/settings/privacy/page.tsx";
const WEB_NOTIFS = "src/components/settings/NotificationPrefs.tsx";
const WEB_TOPICS = "src/components/settings/HashtagManager.tsx";
const WEB_BLOCKED = "src/components/settings/BlockedList.tsx";
const WEB_MUTED = "src/components/settings/MutedList.tsx";
const WEB_TOGGLE = "src/components/settings/SettingToggle.tsx";
const WEB_PUSH = "src/components/pwa/PushToggle.tsx";
const WEB_TOAST = "src/components/ui/ToastProvider.tsx";
const HUB = "apps/mobile/app/settings/index.tsx";
const PRIVACY = "apps/mobile/app/settings/privacy.tsx";
const NOTIFS = "apps/mobile/app/settings/notifications.tsx";
const TOPICS = "apps/mobile/app/settings/topics.tsx";
const CONTROLS = "apps/mobile/src/settings/controls.tsx";
const HEADER = "apps/mobile/src/settings/Header.tsx";
const CARD = "apps/mobile/src/settings/SettingsCard.tsx";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

/** Block comments first, then JSX comment leftovers, then line comments. */
function code(path: string): string {
  return read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

function styleBlock(src: string, key: string): string {
  const m = src.match(new RegExp(`\\n\\s*${key}: \\{([^}]*)\\}`));
  if (!m) throw new Error(`no style ${key}`);
  return m[1];
}

/** A recording stub: every chained call is logged, and the chain resolves to `answer(table)`. */
function db(answer: (what: string) => { data: unknown; error: unknown }) {
  const log: string[] = [];
  function chain(what: string): unknown {
    const result = () => Promise.resolve(answer(what));
    const proxy: Record<string, unknown> = {
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => result().then(ok, bad),
    };
    for (const m of ["select", "eq", "order", "limit", "in", "update", "delete", "maybeSingle"]) {
      proxy[m] = (...args: unknown[]) => {
        log.push(`${what}.${m}(${JSON.stringify(args)})`);
        return chain(what);
      };
    }
    return proxy;
  }
  const client = {
    from: (table: string) => {
      log.push(`from(${table})`);
      return chain(table);
    },
    rpc: (fn: string, args?: unknown) => {
      log.push(`rpc(${fn},${JSON.stringify(args ?? null)})`);
      return chain(`rpc:${fn}`);
    },
  };
  return { client, log };
}

const ok = (data: unknown) => ({ data, error: null });
const boom = { data: null, error: { message: "boom" } };

describe("the hub's General card is the web's, less what has no screen", () => {
  it("every row is a web row, in the web's order", () => {
    const web = read(WEB_HUB);
    const webOrder = [...web.matchAll(/href: "([^"]+)",\s*label: "([^"]+)"/g)].map((m) => m[2]);
    const ours = SETTINGS_ROWS.map((r) => r.label);
    for (const label of ours) expect(webOrder, `${label} is not a web row`).toContain(label);
    const positions = ours.map((l) => webOrder.indexOf(l));
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("and every web General row is either here or written down as not yet", () => {
    const web = read(WEB_HUB);
    const general = web.slice(web.indexOf("const ITEMS"), web.indexOf("const LISTS"));
    const labels = [...general.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]);
    for (const label of labels) {
      const here = SETTINGS_ROWS.some((r) => r.label === label) || (NOT_YET as readonly string[]).includes(label);
      expect(here, `${label} is neither ported nor listed as not yet`).toBe(true);
    }
  });

  it("each row opens a screen that exists", () => {
    for (const row of SETTINGS_ROWS) {
      expect(existsSync(`apps/mobile/app${row.path}.tsx`), `${row.path} has no screen`).toBe(true);
    }
  });

  it("the subs are the web's where they are true", () => {
    const web = read(WEB_HUB);
    for (const label of ["Privacy", "Notifications", "Topics you follow"]) {
      const row = SETTINGS_ROWS.find((r) => r.label === label)!;
      expect(web, `${label}'s sub is not the web's`).toContain(`label: "${label}",\n    sub: "${row.sub}"`);
    }
  });
});

describe("the header and the card are the web's PageHeader and SettingsCard", () => {
  it("56 under the notch, a 24 chevron, a 17 extrabold title, the chrome bar", () => {
    const src = read(HEADER);
    expect(src).toMatch(/height: 56 \+ insets\.top/);
    expect(src).toMatch(/<ChevronLeft size=\{24\}/);
    const heading = styleBlock(src, "heading");
    expect(heading).toMatch(/fontSize: 17/);
    expect(heading).toMatch(/family\.extrabold/);
    expect(styleBlock(src, "bar")).toMatch(/rgba\(10, 10, 10, 0\.96\)/);
  });

  it("rules between card rows are one pixel of border at 70%", () => {
    expect(styleBlock(read(CARD), "rule")).toMatch(/borderTopWidth: 1, borderTopColor: "rgba\(42, 42, 42, 0\.7\)"/);
    expect(read("src/components/settings/SettingsCard.tsx")).toMatch(/divide-border\/70/);
  });
});

describe("Privacy reads and writes what the web's page does", () => {
  it("reads the web's columns for this person, and the mention rule from the private fields", async () => {
    const { client, log } = db((w) =>
      w === "profiles"
        ? ok({ is_private: true, dm_privacy: "following", show_activity: false, hide_read_receipts: true, show_hypes: false })
        : ok({ mention_privacy: "nobody" }),
    );
    const out = await loadPrivacy(client, "me");
    expect(out).toEqual({
      isPrivate: true,
      dmPrivacy: "following",
      showActivity: false,
      hideReadReceipts: true,
      showHypes: false,
      mentionPrivacy: "nobody",
    });
    expect(log).toContain(`profiles.select(${JSON.stringify([PRIVACY_COLUMNS])})`);
    expect(log).toContain(`profiles.eq(${JSON.stringify(["id", "me"])})`);
    expect(log).toContain("rpc(my_private_profile,null)");
    expect(read(WEB_PRIVACY_PAGE)).toContain(`.select("${PRIVACY_COLUMNS}")`);
  });

  it("an empty row gets the web's defaults: public, everyone, activity and hypes shown", async () => {
    const { client } = db((w) => (w === "profiles" ? ok(null) : ok({})));
    expect(await loadPrivacy(client, "me")).toEqual({
      isPrivate: false,
      dmPrivacy: "everyone",
      showActivity: true,
      hideReadReceipts: false,
      showHypes: true,
      mentionPrivacy: "everyone",
    });
  });

  it("a row that cannot be read throws, rather than drawing a private account as public", async () => {
    const { client } = db((w) => (w === "profiles" ? boom : ok({})));
    await expect(loadPrivacy(client, "me")).rejects.toThrow();
  });

  it("a switch writes its one column to this person's row, and says when it failed", async () => {
    const { client, log } = db(() => ok(null));
    expect(await savePrivacy(client, "me", { show_hypes: false })).toBe(true);
    expect(log).toEqual([
      "from(profiles)",
      `profiles.update(${JSON.stringify([{ show_hypes: false }])})`,
      `profiles.eq(${JSON.stringify(["id", "me"])})`,
    ]);
    expect(await savePrivacy(db(() => boom).client, "me", { is_private: true })).toBe(false);
  });

  it("the screen flips first and flips back when the save fails", () => {
    const src = code(PRIVACY);
    const fn = src.slice(src.indexOf("async function save<"), src.indexOf("function askUnblock"));
    expect(fn).toMatch(/setState\(\(s\) => \(s \? \{ \.\.\.s, \[field\]: next \} : s\)\);[\s\S]*await savePrivacy/);
    expect(fn).toMatch(/\} else \{\s*setState\(\(s\) => \(s \? \{ \.\.\.s, \[field\]: before \} : s\)\);\s*say\("Couldn't save, try again", "error"\)/);
  });

  it("each control freezes only itself while it saves", () => {
    const src = code(PRIVACY);
    for (const key of ["private", "activity", "hypes", "receipts"]) {
      expect(src).toMatch(new RegExp(`disabled=\\{pending === "${key}"\\}`));
    }
    expect(src).toMatch(/busy=\{pending === "dm"\}/);
    expect(src).toMatch(/busy=\{pending === "mention"\}/);
  });

  it("every label and sub is the web's", () => {
    const web = read(WEB_PRIVACY);
    const ours = read(PRIVACY);
    const words = [...ours.matchAll(/(?:label|sub)[=:] ?"([^"]+)"/g)].map((m) => m[1]);
    expect(words.length).toBeGreaterThanOrEqual(13);
    for (const w of words) expect(web, `"${w}" is not the web's`).toContain(`"${w}"`);
    for (const t of ["Who can message you", "Who can notify you by mentioning you"]) {
      expect(ours).toContain(`title="${t}"`);
      expect(web).toContain(`title="${t}"`);
    }
  });
});

describe("blocked and muted accounts", () => {
  it("blocked: this person's blocks, newest first, with the blocked profile", async () => {
    const { client, log } = db(() =>
      ok([{ id: "row1", blocked_id: "u1", profiles: [{ display_name: null, username: "maya", avatar_hue: 10, avatar_url: null }] }]),
    );
    expect(await loadBlocked(client, "me")).toEqual([
      { id: "row1", userId: "u1", name: "maya", username: "maya", hue: 10, avatarUrl: null },
    ]);
    expect(log).toContain(`blocked_users.eq(${JSON.stringify(["blocker_id", "me"])})`);
    expect(log).toContain(`blocked_users.order(${JSON.stringify(["created_at", { ascending: false }])})`);
  });

  it("unblocking deletes that block row by its id", async () => {
    const { client, log } = db(() => ok(null));
    expect(await unblock(client, "row1")).toBe(true);
    expect(log).toContain(`blocked_users.eq(${JSON.stringify(["id", "row1"])})`);
    expect(log.some((l) => l.startsWith("blocked_users.delete"))).toBe(true);
  });

  it("muted: two reads, and an account deleted since is left out", async () => {
    const { client, log } = db((w) =>
      w === "muted_users"
        ? ok([{ muted_id: "gone" }, { muted_id: "u2" }])
        : ok([{ id: "u2", display_name: "Ravi", username: "ravi", avatar_hue: null, avatar_url: "x" }]),
    );
    expect(await loadMuted(client, "me")).toEqual([
      { id: "u2", userId: "u2", name: "Ravi", username: "ravi", hue: 280, avatarUrl: "x" },
    ]);
    expect(log).toContain(`muted_users.eq(${JSON.stringify(["muter_id", "me"])})`);
    expect(log).toContain(`profiles.in(${JSON.stringify(["id", ["gone", "u2"]])})`);
  });

  it("nobody muted asks for no profiles", async () => {
    const { client, log } = db(() => ok([]));
    expect(await loadMuted(client, "me")).toEqual([]);
    expect(log).not.toContain("from(profiles)");
  });

  it("unmuting is core's, by muter and muted", async () => {
    const { client, log } = db(() => ok(null));
    expect(await unmute(client, "me", "u2")).toBe(true);
    expect(log).toContain(`muted_users.eq(${JSON.stringify(["muter_id", "me"])})`);
    expect(log).toContain(`muted_users.eq(${JSON.stringify(["muted_id", "u2"])})`);
  });

  it("unblocking asks first, in the web's words; unmuting does not", () => {
    const src = code(PRIVACY);
    expect(src).toMatch(/Alert\.alert\(`Unblock \$\{who\}`, "They'll be able to find you, message you and see your posts again\. They aren't told either way\."/);
    expect(read(WEB_BLOCKED)).toContain("They'll be able to find you, message you and see your posts again. They aren't told either way.");
    expect(src).toMatch(/onAction=\{askUnblock\}/);
    expect(src).toMatch(/onAction=\{\(r\) => void doUnmute\(r\)\}/);
  });

  it("the empty states are the web's", () => {
    const ours = read(PRIVACY);
    for (const [file, title] of [
      [WEB_BLOCKED, "Nobody blocked"],
      [WEB_MUTED, "Nobody muted"],
    ] as const) {
      expect(ours).toContain(`title="${title}"`);
      const text = read(file).match(new RegExp(`title="${title}"\\s*text="([^"]+)"`))![1];
      expect(ours).toContain(`text="${text}"`);
    }
  });
});

describe("Notifications reads and writes what the web's page does", () => {
  it("reads the stored prefs from the private fields, and throws when it cannot", async () => {
    const { client } = db(() => ok({ notif_prefs: { hypes: "highlights" } }));
    expect(await loadNotifPrefs(client)).toEqual({ hypes: "highlights" });
    await expect(loadNotifPrefs(db(() => boom).client)).rejects.toThrow();
  });

  it("a level goes through set_activity_pref with the web's stored value", async () => {
    const { client, log } = db(() => ok({ follows: false }));
    expect(await saveLevel(client, "follows", "off")).toEqual({ follows: false });
    expect(log).toContain(`rpc(set_activity_pref,${JSON.stringify({ p_key: "follows", p_value: false })})`);
    const h = db(() => ok({}));
    await saveLevel(h.client, "hypes", "all");
    expect(h.log).toContain(`rpc(set_activity_pref,${JSON.stringify({ p_key: "hypes", p_value: null })})`);
    expect(await saveLevel(db(() => boom).client, "hypes", "off")).toBeNull();
  });

  it("messages stays its own switch, through set_notif_pref", async () => {
    const { client, log } = db(() => ok({ messages: false }));
    expect(await saveMessages(client, false)).toEqual({ messages: false });
    expect(log).toContain(`rpc(set_notif_pref,${JSON.stringify({ p_key: "messages", p_on: false })})`);
    expect(await saveMessages(db(() => boom).client, true)).toBeNull();
  });

  it("picking All removes the key; the others store theirs", () => {
    const prefs = { hypes: "highlights", messages: false } as unknown as ActivityPrefs;
    expect(withLevel(prefs, "hypes", "all")).toEqual({ messages: false });
    expect(withLevel(prefs, "comments", "off")).toEqual({ hypes: "highlights", messages: false, comments: false });
    expect(prefs).toEqual({ hypes: "highlights", messages: false });
  });

  it("the kinds, their words and the footnote are the web's", () => {
    const web = read(WEB_NOTIFS);
    for (const item of LEVEL_ITEMS) {
      expect(web).toContain(`{ key: "${item.key}", label: "${item.label}", sub: "${item.sub}" }`);
    }
    const foot = "Highlights keeps only people you follow. Off hides that kind from Activity and stops its pings.";
    expect(read(NOTIFS)).toContain(foot);
    expect(web).toContain(foot);
  });

  it("a level that fails to save is put back", () => {
    const src = code(NOTIFS);
    const fn = src.slice(src.indexOf("async function setLevel"), src.indexOf("async function setMessages"));
    expect(fn).toMatch(/if \(!saved\) \{\s*setPrefs\(before\);/);
  });

  it("push: on only with a device row, and the web's words when it cannot", async () => {
    expect(await pushStored(db(() => ok([{ token: "t" }])).client, "me")).toBe(true);
    expect(await pushStored(db(() => ok([])).client, "me")).toBe(false);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await pushStored(db(() => boom).client, "me")).toBe(false);
    log.mockRestore();
    const web = read(WEB_PUSH);
    expect(web).toContain(pushFailureWords("denied"));
    expect(web).toContain(pushFailureWords("failed"));
    expect(code(NOTIFS)).toMatch(/push: perm === "granted" && stored/);
    expect(read(NOTIFS)).toContain('label="Push notifications"');
    expect(web).toContain('label="Push notifications"');
  });
});

describe("Topics you follow", () => {
  it("reads this person's follows, newest first", async () => {
    const { client, log } = db(() => ok([{ tag: "art" }, { tag: "food" }]));
    expect(await loadTopics(client, "me")).toEqual(["art", "food"]);
    expect(log).toContain(`hashtag_follows.eq(${JSON.stringify(["user_id", "me"])})`);
    expect(log).toContain(`hashtag_follows.order(${JSON.stringify(["created_at", { ascending: false }])})`);
  });

  it("unfollowing is the web's toggle", async () => {
    const { client, log } = db(() => ok(null));
    expect(await unfollowTopic(client, "art")).toBe(true);
    expect(log).toEqual([`rpc(toggle_hashtag_follow,${JSON.stringify({ p_tag: "art" })})`]);
    expect(await unfollowTopic(db(() => boom).client, "art")).toBe(false);
  });

  it("removes at once and puts back on failure, with the web's words", () => {
    const src = code(TOPICS);
    expect(src).toMatch(/setList\(list\.filter\(\(t\) => t !== tag\)\);\s*const ok = await unfollowTopic/);
    expect(src).toMatch(/if \(!ok\) \{\s*setList\(prev\);\s*say\("Couldn't update topic", "error"\);/);
    expect(read(WEB_TOPICS)).toContain('"Couldn\'t update topic"');
  });

  it("the empty state and a tag's way out", () => {
    const src = read(TOPICS);
    expect(src).toContain('title="No topics yet" text="Follow a #hashtag from search to see it here."');
    expect(read(WEB_TOPICS)).toContain('text="Follow a #hashtag from search to see it here."');
    // 18 Dec 2026: a tag opens its page (app/tag/[tag]), as the web's
    // tagHref; it opened Search for "#tag" while the phone had no tag page.
    expect(code(TOPICS)).toMatch(/router\.push\(\{ pathname: "\/tag\/\[tag\]", params: \{ tag \} \}\)/);
    expect(code("apps/mobile/app/search.tsx")).toMatch(/useState\(typeof q === "string" \? q : ""\)/);
  });
});

describe("the controls are the web's", () => {
  it("the switch is 44 by 24 with a 20 knob at 2 or 22", () => {
    const src = read(CONTROLS);
    expect(styleBlock(src, "track")).toMatch(/width: 44, height: 24/);
    expect(styleBlock(src, "knob")).toMatch(/width: 20,\s*height: 20/);
    // It slides there (motion/Slide) rather than being placed at `left`.
    expect(code(CONTROLS)).toMatch(/<Slide x=\{on \? 22 : 2\} style=\{styles\.knob\} \/>/);
    expect(read(WEB_TOGGLE)).toMatch(/h-6 w-11/);
    expect(read(WEB_TOGGLE)).toMatch(/left-\[22px\]" : "left-0\.5/);
  });

  it("the level control is 156 wide in the order All, Highlights, Off", () => {
    const src = read(CONTROLS);
    expect(styleBlock(src, "levels")).toMatch(/width: 156/);
    expect(src).toMatch(/LEVEL_ORDER: readonly Level\[\] = \["all", "highlights", "off"\]/);
  });

  it("notices last as long as the web's toasts", () => {
    const m = read(WEB_TOAST).match(/DURATION: Record<ToastKind, number> = \{ success: (\d+), error: (\d+), plain: (\d+) \}/)!;
    expect(NOTICE_MS).toEqual({ success: Number(m[1]), error: Number(m[2]), plain: Number(m[3]) });
  });
});
