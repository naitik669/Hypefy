import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { LOCKED_ROW_LINGER_MS, VAULT_HOLD_MS } from "../packages/core/src/chat-lock";
import {
  JOBS,
  hasPin,
  jobFor,
  loadOverview,
  movedWords,
  moveChats,
  pinPlaces,
  setChatLevel,
  setPin,
  unlock,
  vaultUnlocked,
} from "../apps/mobile/src/vault/api";
import { AWAY_MS, createVaultLock, inChats } from "../apps/mobile/src/vault/lock";
import { createDoors } from "../apps/mobile/src/vault/doors";
import { canEnter, chooseStep, pressDigit } from "../apps/mobile/src/vault/pin";
import { createPullHold } from "../apps/mobile/src/ui/pull";
import { loadInbox, setPinned } from "../apps/mobile/src/messages/load";

/*
 * Locked chats and the Vault on the phone (24 Dec 2026), against the web's
 * src/components/vault and MessagesInbox. What a phone does with a finger
 * and with the app in the background is not proven here: only a device can.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((l) => !/^\s*import\b/.test(l))
    .join("\n");
}
/** Words as read: JSX wraps lines, so runs of space count as one. */
const words = (path: string) => code(path).replace(/&apos;/g, "'").replace(/\s+/g, " ");

type Answer = { data: unknown; error: unknown };
function client(answer: (fn: string, args?: Record<string, unknown>) => Partial<Answer>) {
  const calls: { fn: string; args?: Record<string, unknown> }[] = [];
  return {
    calls,
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      calls.push({ fn, args });
      return { data: null, error: null, ...answer(fn, args) };
    },
  };
}
const refuse = (message: string) => ({ error: { message } });

describe("asking the server", () => {
  it("a right PIN, a wrong one and a refusal are three different answers", async () => {
    const c = client(() => ({ data: true }));
    expect(await unlock(c, "1234")).toEqual({ ok: true });
    expect(c.calls).toEqual([{ fn: "unlock_vault", args: { p_pin: "1234" } }]);
    expect(await unlock(client(() => ({ data: false })), "1")).toEqual({ ok: false, wrong: true, error: "Wrong PIN" });
    expect(await unlock(client(() => refuse("Too many attempts")), "1")).toEqual({
      ok: false,
      wrong: false,
      error: "Too many attempts",
    });
  });

  it("only true is unlocked", async () => {
    expect(await vaultUnlocked(client(() => ({ data: true })))).toBe(true);
    expect(await vaultUnlocked(client(() => ({ data: null })))).toBe(false);
  });

  it("a PIN of unknown length, or a question that failed, gives the pad that takes any PIN", async () => {
    expect(await pinPlaces(client(() => ({ data: 6 })))).toBe(6);
    expect(await pinPlaces(client(() => ({ data: 4, ...refuse("x") })))).toBeNull();
  });

  it("sets the chat PIN, not the app's, and passes on why it could not", async () => {
    const c = client(() => ({}));
    expect(await setPin(c, "4321")).toBeNull();
    expect(c.calls).toEqual([{ fn: "set_lock_pin", args: { p_scope: "chat", p_pin: "4321" } }]);
    expect(await setPin(client(() => refuse("PIN must be 4 digits")), "1")).toBe("PIN must be 4 digits");
    const h = client(() => ({ data: true }));
    expect(await hasPin(h)).toBe(true);
    expect(h.calls[0].args).toEqual({ p_scope: "chat" });
  });

  it("a failed overview is thrown, never taken as no locked chats", async () => {
    expect(await loadOverview(client(() => ({ data: [{ locked: 2, hidden: 1, unread: true, has_pin: true }] })))).toEqual({
      locked: 2,
      hidden: 1,
      unread: true,
      hasPin: true,
    });
    await expect(loadOverview(client(() => refuse("x")))).rejects.toThrow();
  });

  it("a first lock with no PIN asks for one", async () => {
    expect(await setChatLevel(client(() => refuse("Set a PIN first")), "c", "locked")).toMatchObject({ ok: false, needsPin: true });
    expect(await setChatLevel(client(() => refuse("Unlock your chats first")), "c", "locked")).toMatchObject({ needsPin: false });
    const c = client(() => ({}));
    expect(await setChatLevel(c, "c", "hidden")).toEqual({ ok: true });
    expect(c.calls[0]).toEqual({ fn: "set_chat_level", args: { p_conversation_id: "c", p_level: "hidden" } });
  });

  it("moving several stops at the first refusal", async () => {
    const c = client((_fn, args) => (args?.p_conversation_id === "b" ? refuse("Unlock your chats first") : {}));
    expect(await moveChats(c, ["a", "b", "c"], "locked")).toEqual({ moved: 1, refusal: "Unlock your chats first" });
    expect(c.calls.map((x) => x.args?.p_conversation_id)).toEqual(["a", "b"]);
  });
});

describe("a locked list is every chat at its level", () => {
  function db() {
    const asked: { method: string; args: unknown[] }[] = [];
    const convs = ["old", "new", "open"].map((id) => ({ id, last_message_at: null, type: "direct", title: null }));
    const from = (table: string) => {
      let ids: string[] | null = null;
      const b: Record<string, unknown> = {
        then: (res: (a: Answer) => unknown) =>
          Promise.resolve(res({ data: table === "conversations" ? convs.filter((c) => !ids || ids.includes(c.id)) : [], error: null })),
      };
      for (const k of ["select", "eq", "neq", "order", "limit", "in"])
        b[k] = (...args: unknown[]) => {
          if (table === "conversations") asked.push({ method: k, args });
          if (k === "in") ids = args[1] as string[];
          return b;
        };
      return b;
    };
    const levels = [
      { conversation_id: "old", level: "hidden" },
      { conversation_id: "new", level: "locked" },
      { conversation_id: "open", level: "normal" },
    ];
    return { asked, client: { from, rpc: async (fn: string) => ({ data: fn === "my_chat_levels" ? levels : [], error: null }) } as never };
  }

  it("asks for exactly those chats, with no newest-fifty window", async () => {
    const d = db();
    expect((await loadInbox(d.client, "me", "hidden")).map((r) => r.id)).toEqual(["old"]);
    expect(d.asked.find((a) => a.method === "in")?.args).toEqual(["id", ["old"]]);
    expect(d.asked.some((a) => a.method === "limit")).toBe(false);
    expect((await loadInbox(db().client, "me", "locked")).map((r) => r.id)).toEqual(["new"]);
    expect((await loadInbox(db().client, "me")).map((r) => r.id)).toEqual(["open"]);
  });

  it("a pin that changed no row did not happen", async () => {
    const answer = (data: unknown) => {
      const seen: unknown[] = [];
      const b: Record<string, unknown> = { update: (v: unknown) => (seen.push(v), b), eq: () => b, select: async () => ({ data, error: null }) };
      return { seen, client: { from: () => b, rpc: async () => ({ data: null, error: null }) } as never };
    };
    const yes = answer([{ conversation_id: "c" }]);
    expect(await setPinned(yes.client, "c", "me", true, () => "T")).toBe(true);
    expect(yes.seen).toEqual([{ pinned_at: "T" }]);
    expect(await setPinned(answer([]).client, "c", "me", false)).toBe(false);
  });
});

describe("the pad", () => {
  it("the last digit sends a PIN of known length, and no earlier one does", () => {
    expect(pressDigit("123", "4", 4)).toEqual({ pin: "1234", send: true });
    expect(pressDigit("12", "3", 4)).toEqual({ pin: "123", send: false });
    expect(pressDigit("1234", "5", 6)).toEqual({ pin: "12345", send: false });
  });
  it("an older PIN of unknown length waits for Enter, from four digits", () => {
    expect(pressDigit("123", "4", null).send).toBe(false);
    expect([canEnter("123", null), canEnter("1234", null), canEnter("1234", 4)]).toEqual([false, true, false]);
  });
  it("a new PIN is entered twice, and a slip starts again", () => {
    expect(chooseStep(null, "1111")).toEqual({ first: "1111", error: null, send: null });
    expect(chooseStep("1111", "1111")).toMatchObject({ error: null, send: "1111" });
    expect(chooseStep("1111", "2222")).toEqual({ first: null, error: "Those didn't match. Start again.", send: null });
  });
});

describe("locking behind you", () => {
  function make({ left = false, works = true } = {}) {
    const log: string[] = [];
    const s = { now: 0, works, file: left };
    const lock = createVaultLock({
      lock: async () => (log.push("lock"), s.works),
      touch: async () => log.push("touch"),
      flag: { read: async () => s.file, write: async (v) => void (s.file = v) },
      now: () => s.now,
    });
    let told = 0;
    lock.subscribe(() => (told += 1));
    return { lock, log, s, told: () => told };
  }

  it("stays open inside Messages, a chat's info page included", async () => {
    const t = make();
    t.lock.at("/messages/locked");
    t.lock.opened();
    for (const p of ["/messages/abc", "/chat-info/abc", "/messages/abc", "/messages/locked", "/messages"]) t.lock.at(p);
    expect(t.lock.isOpen()).toBe(true);
    expect(t.log).toEqual([]);
    expect(inChats("/messagesx")).toBe(false);
  });

  it("leaving Messages locks, here at once and on the server", async () => {
    const t = make();
    t.lock.at("/messages/locked");
    t.lock.opened();
    t.lock.at("/home");
    expect([t.lock.isOpen(), t.told()]).toEqual([false, 1]);
    expect(await t.lock.settled()).toBe(true);
    expect(t.log).toEqual(["lock"]);
    expect(t.s.file).toBe(false);
  });

  it("the Vault locks on the way back to the inbox; the locked list does not", () => {
    const t = make();
    t.lock.at("/messages/vault");
    t.lock.opened();
    t.lock.at("/messages");
    expect(t.lock.isOpen()).toBe(false);
  });

  it("20 seconds away is allowed, longer is not", () => {
    const t = make();
    t.lock.at("/messages");
    t.lock.opened();
    t.lock.away();
    t.s.now = 20_000;
    t.lock.back();
    expect(t.lock.isOpen()).toBe(true);
    t.lock.away();
    t.s.now = 40_001;
    t.lock.back();
    expect(t.lock.isOpen()).toBe(false);
    expect(AWAY_MS).toBe(20_000);
  });

  it("an answer that arrives after they left does not leave it open", () => {
    const t = make();
    t.lock.at("/home");
    t.lock.opened();
    expect(t.lock.isOpen()).toBe(false);
  });

  it("what the last run left open is locked before any door is asked about", async () => {
    const t = make({ left: true });
    expect(await t.lock.settled()).toBe(true);
    expect(t.log).toEqual(["lock"]);
    expect(t.s.file).toBe(false);
    const clean = make();
    await clean.lock.settled();
    expect(clean.log).toEqual([]);
  });

  it("a lock the server never got keeps every door shut until it does", async () => {
    const t = make({ works: false });
    t.lock.at("/messages");
    t.lock.opened();
    await Promise.resolve();
    t.lock.at("/home");
    expect(await t.lock.settled()).toBe(false);
    expect(t.s.file).toBe(true);
    t.s.works = true;
    expect(await t.lock.settled()).toBe(true);
  });

  it("the server's fifteen minutes are renewed only while open and in Messages", () => {
    const t = make();
    t.lock.at("/messages");
    t.lock.keep();
    expect(t.log).toEqual([]);
    t.lock.opened();
    t.lock.keep();
    expect(t.log).toEqual(["touch"]);
  });
});

describe("a door, with the lock's say in it", () => {
  function make(trusted: boolean) {
    const log: string[] = [];
    const lock = { settled: async () => (log.push("settled"), trusted), opened: () => void log.push("opened") };
    const c = {
      rpc: async (fn: string) => {
        log.push(fn);
        return { data: fn === "my_chat_levels" ? [{ conversation_id: "a", level: "locked" }, { conversation_id: "n", level: "normal" }] : true, error: null };
      },
    };
    return { log, doors: createDoors(lock, async () => c) };
  }

  it("the server saying open is not enough while a lock is still owed", async () => {
    const t = make(false);
    expect(await t.doors.askDoor("a")).toEqual({ level: "locked", shut: true });
    expect(await t.doors.askDoor("n")).toEqual({ level: "normal", shut: false });
    expect(await t.doors.askVault()).toBe(false);
    expect(t.log).not.toContain("opened");
  });

  it("what is found open is told to the lock; an ordinary chat is not", async () => {
    const t = make(true);
    expect(await t.doors.askDoor("n")).toEqual({ level: "normal", shut: false });
    expect(t.log).not.toContain("opened");
    expect(await t.doors.askDoor("a")).toEqual({ level: "locked", shut: false });
    expect(await t.doors.askVault()).toBe(true);
    expect(t.log.filter((x) => x === "opened")).toHaveLength(2);
  });

  it("an owed lock goes before the PIN, never after it", async () => {
    const t = make(true);
    expect(await t.doors.enter("1234")).toEqual({ ok: true });
    expect(t.log).toEqual(["settled", "unlock_vault", "opened"]);
  });
});

describe("pull and hold", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  function hold() {
    const log: (string | boolean)[] = [];
    return { log, hold: createPullHold(VAULT_HOLD_MS, { counting: (y) => log.push(y), fire: () => log.push("fire") }) };
  }

  it("opens after the hold, once, and that pull is not also a refresh", () => {
    const h = hold();
    h.hold.move(100);
    vi.advanceTimersByTime(599);
    expect(h.log).toEqual([true]);
    vi.advanceTimersByTime(1);
    h.hold.move(110);
    vi.advanceTimersByTime(2000);
    expect(h.log).toEqual([true, false, "fire"]);
    expect(h.hold.end()).toBe(true);
    expect(h.hold.end()).toBe(false);
  });

  it("easing off or letting go starts again from nothing", () => {
    const h = hold();
    h.hold.move(105);
    vi.advanceTimersByTime(500);
    h.hold.move(99);
    h.hold.move(105);
    vi.advanceTimersByTime(500);
    expect(h.hold.end()).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(h.log).not.toContain("fire");
  });

  it("uses the web's distance", () => {
    expect(code("src/components/ui/PullToRefresh.tsx")).toMatch(/const HOLD_AT = 100;/);
    expect(LOCKED_ROW_LINGER_MS).toBe(6500);
  });
});

describe("the web's words", () => {
  const WEB = (f: string) => words(`src/components/vault/${f}.tsx`);
  const PHONE = (f: string) => words(`apps/mobile/src/vault/${f}.tsx`);
  const both = (web: string, phone: string, lines: string[]) => {
    for (const line of lines) {
      expect(web, `web: ${line}`).toContain(line);
      expect(phone, `phone: ${line}`).toContain(line);
    }
  };

  it("on the door and in choosing a PIN", () => {
    both(WEB("VaultGate"), PHONE("VaultGate"), ["Forgot PIN?", '"Enter your PIN"', "CASE_OPEN_MS = 320", "CASE_REFUSE_MS = 900"]);
    both(WEB("ChatPinSetup"), PHONE("PinSetup"), [
      "Choose a PIN for locked chats",
      "Choose a new PIN",
      "Enter it again",
      "Once more, so a slip doesn't lock you out.",
      "Four digits. It opens your locked chats, and is separate from the app lock.",
    ]);
  });

  it("in Settings, where the Vault is explained", () => {
    both(WEB("ChatLockSettings"), PHONE("ChatLockCard"), [
      "PIN set for locked chats",
      "No chat PIN yet",
      "Hold a chat in Messages and choose Lock chat. Locked chats move behind a row at the top of Messages and open with this PIN.",
      "A locked chat can also be hidden in your Vault, which has no button: pull Messages down and keep holding, or type your PIN into Messages search and press Enter.",
      "This keeps chats out of sight on your device. It does not encrypt them.",
    ]);
    expect(code("apps/mobile/app/settings/privacy.tsx")).toMatch(/<ChatLockCard say=\{say\} \/>/);
  });

  it("in the ⋯ menu's jobs, and in the hold menu", () => {
    const web = WEB("VaultHeader");
    for (const level of ["locked", "hidden"] as const)
      for (const job of JOBS[level]) {
        const j = jobFor(job, level);
        expect(web).toContain(`{ to: "${j.to}" as ChatLevel, menu: "${j.menu}", title: "${j.title}", verb: "${j.verb}", done: "${j.done}" }`);
      }
    const inbox = words("src/components/messages/MessagesInbox.tsx");
    for (const w of ["Hidden in your Vault", "Back in Locked chats", "Chat locked", "Chat unlocked"]) expect(inbox).toContain(w);
    expect([movedWords("locked", "hidden"), movedWords("hidden", "locked"), movedWords("normal", "locked"), movedWords("locked", "normal")]).toEqual([
      "Hidden in your Vault",
      "Back in Locked chats",
      "Chat locked",
      "Chat unlocked",
    ]);
    both(inbox, words("apps/mobile/app/(tabs)/messages.tsx"), [
      "Lock chat",
      "Hide in Vault",
      "Unhide",
      "Unlock chat",
      "Pin to top",
      "No locked chats. Hold a chat in Messages and choose Lock chat.",
      "Your Vault is empty. Hold a locked chat and choose Hide in Vault.",
    ]);
  });
});

describe("the screens", () => {
  const INBOX = code("apps/mobile/app/(tabs)/messages.tsx");
  it("a locked list asks before it reads, and draws the door instead of the list", () => {
    const load = INBOX.slice(INBOX.indexOf("const fetchAll"), INBOX.indexOf("const apply"));
    expect(load.indexOf('if (!(await askVault())) return { kind: "shut" }')).toBeGreaterThan(-1);
    expect(load.indexOf("askVault()")).toBeLessThan(load.indexOf("read(level)"));
    expect(INBOX.indexOf("if (shut) {")).toBeLessThan(INBOX.indexOf("<FlatList"));
    expect(INBOX).toMatch(/vaultLock\.subscribe\(\(\) => \{\s*drawn\.current = \+\+asked\.current;\s*apply\(\{ kind: "shut" \}\);/);
  });
  it("a failed overview leaves the Locked chats row as it was", () => {
    expect(INBOX).toMatch(/loadOverview\(supabase as never\)\.catch\(\(\) => null\)/);
    expect(INBOX).toMatch(/if \(result\.vault\) setVault\(result\.vault\);/);
  });
  it("the row starts its own seconds, and locking another chat shows it again", () => {
    expect(INBOX).toMatch(/<LockedRow [^>]*onAppear=\{showLockedRow\}/);
    expect(INBOX).toMatch(/await reload\(\);\s*if \(next === "locked"\) showLockedRow\(\);/);
  });
  it("each route draws its own level", () => {
    expect(code("apps/mobile/app/messages/locked.tsx")).toMatch(/<Inbox level="locked" \/>/);
    expect(code("apps/mobile/app/messages/vault.tsx")).toMatch(/<Inbox level="hidden" \/>/);
  });
  it("the ways into the Vault are offered only when something is in it", () => {
    expect(INBOX).toMatch(/onHold:\s*level === "normal" && vault\.hidden > 0\s*\?/);
    expect(INBOX).toMatch(/if \(level !== "normal" \|\| vault\.hidden === 0 \|\| !looksLikePin\(q\)\) return;/);
  });
  it("a chat, and its info page, shut when the vault locks", () => {
    const thread = code("apps/mobile/app/messages/[id].tsx");
    expect(thread).toMatch(/vaultLock\.subscribe\(\(\) => \{\s*if \(kept\.current\) apply\(\{ kind: "shut" \}\);/);
    expect(thread).toMatch(/kept\.current = result\.kind === "ok" && result\.level !== "normal";/);
    const info = code("apps/mobile/app/chat-info/[id].tsx");
    expect(info).toMatch(/if \(door\.shut\) leave\(\);/);
    expect(info).toMatch(/if \(locked\) leave\(\);/);
  });
  it("the lock is listening from the root", () => {
    expect(code("apps/mobile/app/_layout.tsx")).toMatch(/<VaultAutoLock \/>/);
    const auto = code("apps/mobile/src/vault/VaultAutoLock.tsx");
    expect(auto).toMatch(/vaultLock\.at\(pathname\), \[pathname\]/);
    expect(auto).toMatch(/state === "active"\) vaultLock\.back\(\);\s*else if \(state === "background"\) vaultLock\.away\(\);/);
  });
});
