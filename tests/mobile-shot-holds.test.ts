// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rowBox } from "@hypefy/core/hold-row";
import { fanSpots } from "@hypefy/core/folder-fan";
import { holdPress } from "../apps/mobile/src/nav/press";
import { centreOf, faceAt, forgetQuickTargets, quickTargets, QUICK, rowHeight, SHARE_HOLD_MS, SHARE_SLOP } from "../apps/mobile/src/share/quick";
import { fileExactly, firstSave, forgetFolders, loadFiling, recount } from "../apps/mobile/src/library/filing";

/**
 * Hold Share to send to someone, hold the bookmark to file it: the gesture,
 * what each menu reads and writes, and both menus run with React Native's
 * parts swapped for plain ones.
 */
type Props = Record<string, unknown> & { children?: ReactNode };
type Call = [string, Record<string, unknown> | undefined];
const live = vi.hoisted(() => ({
  calls: [] as unknown[],
  answer: (_fn: string): unknown => ({ data: [], error: null }),
  inside: [] as string[],
  hint: "true" as string | null,
}));

vi.mock("react-native", () => {
  const box = ({ children, accessibilityLabel }: Props) => createElement("div", { "aria-label": accessibilityLabel as string }, children);
  return {
    ActivityIndicator: () => createElement("i", null, "loading"),
    Pressable: ({ children, onPress, accessibilityLabel }: Props) =>
      createElement("button", { onClick: onPress as never, "aria-label": accessibilityLabel as string }, typeof children === "function" ? null : (children as ReactNode)),
    ScrollView: box,
    StyleSheet: { create: (s: unknown) => s, absoluteFill: {} },
    Text: ({ children }: Props) => createElement("span", null, children),
    View: box,
    useWindowDimensions: () => ({ width: 400, height: 800 }),
  };
});
vi.mock("expo-haptics", () => ({
  selectionAsync: async () => {},
  impactAsync: async () => {},
  notificationAsync: async () => {},
  ImpactFeedbackStyle: {},
  NotificationFeedbackType: {},
}));
vi.mock("lucide-react-native", () => {
  const none = () => null;
  return { Bookmark: none, Check: none, MoreHorizontal: none, Plus: none, Share2: none };
});
vi.mock("../apps/mobile/node_modules/react/index.js", async () => await import("react"));
vi.mock("../apps/mobile/src/theme", () => ({ family: {}, palette: {} }));
vi.mock("../apps/mobile/src/avatar", () => ({ Avatar: () => null }));
vi.mock("../apps/mobile/src/motion/Appear", () => ({ Appear: ({ children }: Props) => createElement("div", null, children) }));
vi.mock("../apps/mobile/src/library/FolderArt", () => ({ FolderArt: () => null }));
vi.mock("../apps/mobile/src/library/FolderEditor", () => ({ FolderEditor: ({ open }: Props) => (open ? createElement("b", null, "editor") : null) }));
vi.mock("../apps/mobile/src/library/PickSheet", () => ({
  // "Save it to", opened from the Saved again toast; its real sheet pulls in
  // the whole modal stack, which is not what these tests are driving.
  PickSheet: ({ open }: Props) => (open ? createElement("b", null, "pick") : null),
}));
vi.mock("../apps/mobile/src/nav/HoldButton", () => ({}));
vi.mock("../apps/mobile/src/spotlight/files", () => ({
  deviceFiles: { read: async () => live.hint, write: async (_: string, t: string) => void (live.hint = t) },
}));
vi.mock("../apps/mobile/src/supabase", () => ({
  supabase: {
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      live.calls.push([fn, args]);
      return live.answer(fn);
    },
    from: () => ({ select: () => ({ eq: async () => ({ data: live.inside.map((collection_id) => ({ collection_id })), error: null }) }) }),
  },
}));

type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number };
type Hook<Tap extends unknown[], Drop extends unknown[]> = (o: Record<string, unknown>) => {
  press: { arm: () => void; tap: (...a: Tap) => void; open: (b: Box) => boolean; slide: (x: number, y: number) => void; drop: (...a: Drop) => void };
  overlay: ReactNode;
};
// By name, not by path: the website's type check would follow a path into the phone's own imports.
const at = (path: string) => import(/* @vite-ignore */ `../apps/mobile/src/${path}`);
const useSaveMenus: Hook<[Box | null], [boolean]> = (await at("library/useSaveMenus.tsx")).useSaveMenus;
const useQuickShare: Hook<[], []> = (await at("share/useQuickShare.tsx")).useQuickShare;

const calls = () => live.calls as Call[];
const called = (fn: string) => calls().filter(([f]) => f === fn);
const button: Box = { left: 350, top: 600, width: 40, height: 44, right: 390, bottom: 644 };

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  live.calls.length = 0;
  live.inside = [];
  live.hint = "true";
  live.answer = () => ({ data: [], error: null });
  forgetFolders();
  forgetQuickTargets();
});

describe("a finger on a button that answers a hold", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const press = (opens = true) => {
    const said: string[] = [];
    const p = holdPress(260, 16, {
      arm: () => said.push("arm"),
      tap: () => said.push("tap"),
      open: () => (said.push("open"), opens),
      slide: (x) => said.push(`slide ${x}`),
      drop: (still) => said.push(`drop ${still}`),
      cancel: () => said.push("cancel"),
    });
    return { p, said };
  };

  it("let go early is a tap, and only a tap", () => {
    const { p, said } = press();
    p.down(0, 0);
    vi.advanceTimersByTime(259);
    p.up(0, 0);
    vi.advanceTimersByTime(999);
    expect(said).toEqual(["arm", "tap"]);
  });

  it("held, slid and let go chooses, and is no tap", () => {
    const { p, said } = press();
    p.down(0, 0);
    vi.advanceTimersByTime(260);
    expect(p.holding()).toBe(true);
    p.move(50, 0);
    p.up(50, 0);
    expect(said).toEqual(["arm", "open", "slide 50", "drop false"]);
    expect(p.holding()).toBe(false);
  });

  it("let go where it landed is still", () => {
    const { p, said } = press();
    p.down(0, 0);
    vi.advanceTimersByTime(260);
    p.up(5, 5);
    expect(said.at(-1)).toBe("drop true");
  });

  it("a swipe that starts on it is neither", () => {
    const { p, said } = press();
    p.down(0, 0);
    p.move(0, 40);
    vi.advanceTimersByTime(999);
    p.up(0, 90);
    expect(said).toEqual(["arm"]);
  });

  it("with nothing to raise it stays a tap", () => {
    const { p, said } = press(false);
    p.down(0, 0);
    vi.advanceTimersByTime(260);
    p.up(0, 0);
    expect(said).toEqual(["arm", "open", "tap"]);
  });

  it("taken away with the menu up puts the menu away; before that it does nothing", () => {
    const { p, said } = press();
    p.down(0, 0);
    p.gone();
    vi.advanceTimersByTime(999);
    p.down(0, 0);
    vi.advanceTimersByTime(260);
    p.gone();
    expect(said).toEqual(["arm", "arm", "open", "cancel"]);
  });
});

const person = (id: string) => ({ kind: "person", id, name: id, username: id, avatar_hue: null, avatar_url: null });

describe("who the Share row offers", () => {
  it("asks once for an account however many Shots ask, and again for another", async () => {
    let n = 0;
    const db = { rpc: async () => ({ data: [person(`p${++n}`)], error: null }) };
    const [a, b] = await Promise.all([quickTargets(db, "me"), quickTargets(db, "me")]);
    await quickTargets(db, "me");
    expect(n).toBe(1);
    expect(a).toEqual(b);
    expect((await quickTargets(db, "other"))[0].id).toBe("p2");
  });

  it("a failure is not remembered", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const bad = { rpc: async () => ({ data: null, error: { message: "no" } }) };
    expect(await quickTargets(bad, "me")).toEqual([]);
    expect(await quickTargets({ rpc: async () => ({ data: [person("a")], error: null }) }, "me")).toHaveLength(1);
  });

  it("only a thumb on the card picks a face: the button under it never does", () => {
    const { left, width, tile } = rowBox(button, 5, 400, "end");
    const row = { left, width, tile, top: button.top - 8 - rowHeight(tile) };
    const y = row.top + 30;
    expect(faceAt(row, 5, centreOf(row, 0), y)).toBe(0);
    expect(faceAt(row, 5, centreOf(row, 4), y)).toBe(4);
    expect(faceAt(row, 5, (centreOf(row, 1) + centreOf(row, 2)) / 2 + 3, y)).toBe(2);
    expect(faceAt(row, 5, button.left + 20, button.top + 10)).toBeNull();
    expect(faceAt(row, 5, row.left - 20, y)).toBeNull();
  });

  it("holds as long as the website's", () => {
    const web = readFileSync("src/components/feed/QuickShare.tsx", "utf8");
    expect(web).toContain(`holdMs={${SHARE_HOLD_MS}}`);
    expect(web).toContain(`const TARGETS = ${QUICK};`);
    expect(readFileSync("src/components/layout/NavHoldMenu.tsx", "utf8")).toContain(`const ROW_SLOP_PX = ${SHARE_SLOP};`);
  });
});

const folderRow = (id: string) => ({ id, name: id, emoji: null, color: "lime", position: 0, item_count: 2, covers: [], is_owner: true });

describe("filing from the bookmark", () => {
  const db = (over: Record<string, unknown> = {}) => ({
    rpc: async (fn: string) => (over[fn] ?? { data: [folderRow("f1")], error: null }) as never,
    from: () => ({ select: () => ({ eq: async () => (over.items ?? { data: [{ collection_id: "f1" }], error: null }) as never }) }),
  });

  it("reads your playlists and which of them it is in", async () => {
    const got = await loadFiling(db(), "me", { shot: "s" });
    expect(got!.folders.map((f) => f.id)).toEqual(["f1"]);
    expect([...got!.inside]).toEqual(["f1"]);
  });

  it("a refusal is not an empty Library", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const no = { data: null, error: { message: "no" } };
    expect(await loadFiling(db({ get_folders: no }), "me", { shot: "s" })).toBeNull();
    expect(await loadFiling(db({ items: no }), "me", { shot: "s" })).toBeNull();
  });

  it("files a Shot as a Shot, in exactly those", async () => {
    const asked: Call[] = [];
    const ok = await fileExactly({ ...db(), rpc: async (fn, args) => (asked.push([fn, args]), { data: null, error: null }) }, { shot: "s" }, new Set(["a", "b"]));
    expect(ok).toBe(true);
    expect(asked).toEqual([["set_item_folders", { p_shot: "s", p_folders: ["a", "b"] }]]);
  });

  it("keeps the counts in step", () => {
    const f = (id: string, itemCount: number) => ({ id, itemCount }) as never;
    expect(recount([f("a", 1), f("b", 0), f("c", 5)], new Set(["a", "c"]), new Set(["b", "c"])).map((x) => x.itemCount)).toEqual([0, 1, 5]);
  });

  it("explains the hold once, and never when it cannot remember doing so", async () => {
    let kept: string | null = null;
    const files = { read: async () => kept, write: async (_: string, t: string) => void (kept = t) };
    expect(await firstSave(files)).toBe(true);
    expect(await firstSave(files)).toBe(false);
    expect(await firstSave({ ...files, read: async () => null, write: async () => Promise.reject(new Error("full")) })).toBe(false);
  });
});

let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? "";
const click = (label: string) =>
  act(async () => {
    const b = [...host.querySelectorAll("button")].find((x) => x.getAttribute("aria-label") === label || x.textContent === label);
    if (!b) throw new Error(`no button ${label} in ${text()}`);
    b.click();
  });
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("the bookmark's menus, run", () => {
  let hook: ReturnType<typeof useSaveMenus>;
  let savedNow: boolean;
  let said: string[];
  let held: boolean[];
  let persisted: boolean[];
  let allow: boolean;
  function Save({ saved }: { saved: boolean }) {
    // eslint-disable-next-line react-hooks/globals
    hook = useSaveMenus({
      target: { shot: "s1" },
      userId: "me",
      saved,
      setSaved: (s: boolean) => {
        savedNow = s;
        void draw();
      },
      persist: async (next: boolean) => {
        persisted.push(next);
        if (allow) savedNow = next;
        return allow;
      },
      onHold: (on: boolean) => void held.push(on),
      say: (t: string) => void said.push(t),
      iconSize: 28,
    });
    return hook.overlay;
  }
  const draw = () => root.render(createElement(Save, { saved: savedNow }));
  const redraw = () => act(async () => draw());
  beforeEach(async () => {
    savedNow = false;
    allow = true;
    said = [];
    held = [];
    persisted = [];
    live.answer = (fn) => (fn === "get_folders" ? { data: [folderRow("Food"), folderRow("Gym")], error: null } : { data: null, error: null });
    await redraw();
  });

  it("a tap saves, then drops down the playlists; one that is saved only opens them", async () => {
    await act(async () => hook.press.tap(button));
    await redraw();
    expect(persisted).toEqual([true]);
    expect(text()).toContain("Everything you keep");
    expect(text()).toContain("Food");
    await click("Close");
    await act(async () => hook.press.tap(button));
    expect(persisted).toEqual([true]);
    expect(text()).toContain("Food");
  });

  it("a refused save opens nothing", async () => {
    allow = false;
    await act(async () => hook.press.tap(button));
    expect(text()).toBe("");
  });

  it("the very first save explains the hold instead", async () => {
    live.hint = null;
    await act(async () => hook.press.tap(button));
    expect(text()).toContain("Hold it for folders");
    expect(text()).not.toContain("Everything you keep");
    await click("Got it");
    expect(text()).toBe("");
  });

  const hold = async () => {
    await act(async () => hook.press.arm());
    await act(async () => void hook.press.open(button));
  };

  it("a hold, a slide and a release files it there, and the reel holds still meanwhile", async () => {
    await hold();
    expect(text()).toContain("Gym");
    expect(held).toEqual([true]);
    const gym = fanSpots(button, 3, { width: 400, height: 800 })[1];
    await act(async () => hook.press.slide(gym.x, gym.y));
    await act(async () => hook.press.drop(false));
    expect(called("set_item_folders")).toEqual([["set_item_folders", { p_shot: "s1", p_folders: ["Gym"] }]]);
    expect(said).toEqual(["Saved to Gym"]);
    expect(savedNow).toBe(true);
    expect(held.at(-1)).toBe(false);
  });

  it("let go in place leaves the fan up to be tapped; off to the side puts it away", async () => {
    await hold();
    await act(async () => hook.press.drop(true));
    await click("Save to Food");
    expect(called("set_item_folders")).toHaveLength(1);
    await hold();
    await act(async () => hook.press.drop(false));
    expect(text()).toBe("");
    expect(called("set_item_folders")).toHaveLength(1);
  });

  it("a refused filing says so and is not left looking saved", async () => {
    live.answer = (fn) => (fn === "get_folders" ? { data: [folderRow("Food")], error: null } : { data: null, error: { message: "no" } });
    await hold();
    await act(async () => hook.press.drop(true));
    await click("Save to Food");
    expect(said).toEqual(["Couldn't update playlists"]);
    expect(savedNow).toBe(false);
  });

  it("taking it out of the Library offers Undo, and the next save puts it back where it was", async () => {
    const { clearToast, currentToast } = await import("../apps/mobile/src/ui/toast");
    clearToast();
    // Saved, and filed in Food.
    savedNow = true;
    live.inside = ["Food"];
    await redraw();
    await act(async () => hook.press.tap(button));
    await click("Library");

    expect(persisted.at(-1)).toBe(false);
    expect(currentToast()?.text).toBe("Removed from your Library");
    expect(currentToast()?.action?.detail).toBe("It was in Food");

    // Undo: back in the Library and back in Food.
    await act(async () => currentToast()!.action!.run());
    expect(persisted.at(-1)).toBe(true);
    expect(called("set_item_folders").at(-1)).toEqual(["set_item_folders", { p_shot: "s1", p_folders: ["Food"] }]);
    clearToast();
  });

  it("a second save after taking it out says so, and offers the playlists", async () => {
    const { clearToast, currentToast } = await import("../apps/mobile/src/ui/toast");
    clearToast();
    savedNow = true;
    live.inside = ["Food"];
    await redraw();
    await act(async () => hook.press.tap(button));
    await click("Library");
    await click("Close");
    // The bookmark is drawn empty again before the second save.
    await redraw();
    clearToast();

    // Saving it again: not a first save, so it goes back where it was.
    await act(async () => hook.press.tap(button));
    expect(currentToast()?.text).toBe("Saved again");
    expect(currentToast()?.action?.label).toBe("Playlists");
    expect(currentToast()?.action?.detail).toBe("Back in Food");
    expect(called("set_item_folders").at(-1)).toEqual(["set_item_folders", { p_shot: "s1", p_folders: ["Food"] }]);

    // Playlists opens "Save it to".
    await act(async () => currentToast()!.action!.run());
    await redraw();
    expect(text()).toContain("pick");
    clearToast();
  });

  it("New opens the playlist editor", async () => {
    await hold();
    await act(async () => hook.press.drop(true));
    await click("New playlist");
    expect(text()).toBe("editor");
  });

  it("playlists that could not be read say so", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    live.answer = () => ({ data: null, error: { message: "no" } });
    await act(async () => hook.press.tap(button));
    expect(text()).toContain("Couldn’t load your playlists.");
  });
});

describe("the row of faces, run", () => {
  let hook: ReturnType<typeof useQuickShare>;
  let said: string[];
  let sheet: number;
  function Share() {
    // eslint-disable-next-line react-hooks/globals
    hook = useQuickShare({ viewerId: "me", kind: "shot", id: "s1", near: true, onOpenSheet: () => void sheet++, onHold: () => {}, say: (t: string) => void said.push(t) });
    return hook.overlay;
  }
  const spot = (i: number, count: number) => {
    const { left, width, tile } = rowBox(button, count, 400, "end");
    const row = { left, width, tile, top: button.top - 8 - rowHeight(tile) };
    return [centreOf(row, i), row.top + 20] as const;
  };
  const start = async (data: unknown[]) => {
    said = [];
    sheet = 0;
    live.answer = (fn) => (fn === "share_suggestions" ? { data, error: null } : { data: "chat-1", error: null });
    await act(async () => root.render(createElement(Share)));
  };
  /** The check stays up a moment before the row can be raised again. */
  const beat = () => act(async () => void (await new Promise((done) => setTimeout(done, 450))));
  const pick = async (i: number, count: number) => {
    await act(async () => void hook.press.open(button));
    await act(async () => hook.press.slide(...spot(i, count)));
    await act(async () => hook.press.drop());
  };

  it("sends this Shot to the face let go on, once", async () => {
    await start([person("Maya"), person("Leo")]);
    await pick(1, 3);
    expect(called("get_or_create_dm")).toEqual([["get_or_create_dm", { p_other: "Leo" }]]);
    expect(called("send_message")).toEqual([["send_message", { p_conversation_id: "chat-1", p_kind: "shot", p_shot_id: "s1" }]]);
    expect(said).toEqual(["Sent to Leo"]);
    expect(text()).toContain("Sent to Leo");
  });

  it("let go without sliding sends to nobody", async () => {
    await start([person("Maya")]);
    await act(async () => void hook.press.open(button));
    expect(text()).toContain("Slide to a friend");
    await act(async () => hook.press.drop());
    expect(called("send_message")).toEqual([]);
    expect(sheet).toBe(0);
    expect(text()).toBe("");
  });

  it("the last tile opens the whole sheet", async () => {
    await start([person("Maya")]);
    await pick(1, 2);
    expect(sheet).toBe(1);
    expect(called("send_message")).toEqual([]);
  });

  it("with nobody to offer, the hold stays a tap", async () => {
    await start([]);
    expect(hook.press.open(button)).toBe(false);
  });

  it("a send that failed says so and can be tried again", async () => {
    await start([person("Maya")]);
    live.answer = () => ({ data: null, error: { message: "no" } });
    await pick(0, 2);
    expect(said).toEqual(["Couldn't send"]);
    live.answer = () => ({ data: "chat-1", error: null });
    await beat();
    await pick(0, 2);
    expect(called("send_message")).toHaveLength(1);
    // And one that went is not sent twice.
    await beat();
    await pick(0, 2);
    expect(called("send_message")).toHaveLength(1);
  });

  it("the faces float on a dimmed page here too, with More on the end", () => {
    // The web's bare row (NavHoldMenu `bare`), which the phone has no card
    // for either: same veil, same last tile.
    const phone = readFileSync("apps/mobile/src/share/useQuickShare.tsx", "utf8");
    expect(phone).toContain('backgroundColor: "rgba(0, 0, 0, 0.72)"');
    expect(phone).not.toMatch(/\n  card: \{/);
    expect(phone).toContain("<MoreHorizontal size={22}");
    const web = readFileSync("src/components/feed/QuickShare.tsx", "utf8");
    expect(web).toContain('label: "More", icon: MoreHorizontal');
    expect(web).toMatch(/\n      bare\n/);
  });

  it("the Shots rail draws both, over everything else", () => {
    const reel = readFileSync("apps/mobile/app/(tabs)/shots.tsx", "utf8").split("function Reel(")[1];
    expect(reel).toMatch(/\{\.\.\.saveMenus\.press\}[^>]*>\s*<Bookmark/);
    expect(reel).toMatch(/\{quickShare\.overlay\}\s*\{saveMenus\.overlay\}/);
    expect(reel.match(/onHold: onPinch/g)).toHaveLength(2);
  });
});
