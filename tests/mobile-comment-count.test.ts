import { act, createElement, forwardRef, useImperativeHandle, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Writing or deleting a comment moves the number on the card you came from
 * (25 Dec 2026). The screen counted right, and Home's card went on showing
 * what it had been loaded with.
 */
type Props = Record<string, unknown> & { children?: ReactNode };
type Row = { id: string; body: string };
const live = vi.hoisted(() => ({ rows: [] as { id: string; body: string }[], readBack: true, deletes: true, counted: true }));

vi.mock("react-native", () => {
  const box = ({ children }: Props) => createElement("div", null, children);
  const Text = ({ children, onPress }: Props) => createElement("span", { onClick: onPress as never }, children);
  return {
    ActivityIndicator: () => null,
    FlatList: ({ data, renderItem }: { data: unknown[]; renderItem: (i: { item: unknown }) => ReactNode }) =>
      createElement("section", null, data.map((item, i) => createElement("div", { key: i }, renderItem({ item })))),
    KeyboardAvoidingView: box,
    Modal: box,
    Platform: { OS: "android" },
    Pressable: ({ children, onPress, accessibilityLabel }: Props) =>
      createElement("div", { role: "button", "aria-label": accessibilityLabel as string, onClick: onPress as never }, children),
    StyleSheet: { create: (s: unknown) => s, absoluteFill: {} },
    Text,
    TextInput: ({ value, onChangeText, onSubmitEditing, accessibilityLabel }: Props) =>
      createElement("input", {
        value: value as string,
        "aria-label": accessibilityLabel as string,
        onChange: (e: { target: { value: string } }) => (onChangeText as (t: string) => void)(e.target.value),
        onKeyDown: onSubmitEditing as never,
      }),
    // A row measures itself when it is held, so the comment can lift where
    // it stands: the stand-in answers with a box of its own.
    View: forwardRef(function View({ children }: Props, ref: unknown) {
      useImperativeHandle(ref as never, () => ({
        measureInWindow: (cb: (l: number, t: number, w: number, h: number) => void) => cb(16, 300, 358, 72),
      }));
      return createElement("div", null, children);
    }),
    // The wash on a comment you just left (motion/Melt).
    Animated: { View: box, Value: class { interpolate() { return ""; } }, timing: () => ({ start() {}, stop() {} }) },
    Easing: { out: (f: unknown) => f, ease: () => 0 },
    AccessibilityInfo: { addEventListener: () => ({ remove() {} }), isReduceMotionEnabled: async () => false },
    useWindowDimensions: () => ({ width: 390, height: 844 }),
  };
});
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock("expo-router", () => ({ router: { push() {}, back() {} } }));
vi.mock("expo-image", () => ({ Image: () => null }));
vi.mock("expo-image-picker", () => ({}));
vi.mock("expo-clipboard", () => ({}));
vi.mock("expo", () => ({ uuid: { v4: () => "x" } }));
vi.mock("lucide-react-native", () => {
  const none = () => null;
  return Object.fromEntries(
    ["ArrowUp", "Check", "ChevronDown", "ChevronLeft", "Copy", "CornerUpLeft", "Flag", "Image", "MoreHorizontal", "Pencil", "Pin", "PinOff", "Trash2", "X"].map((n) => [n, none]),
  );
});
vi.mock("../apps/mobile/node_modules/react/index.js", () => import("react"));
vi.mock("../apps/mobile/node_modules/react/jsx-runtime.js", () => import("react/jsx-runtime"));
vi.mock("../apps/mobile/node_modules/react/jsx-dev-runtime.js", () => import("react/jsx-dev-runtime"));
const none = vi.hoisted(() => () => null);
vi.mock("../apps/mobile/src/create/render", () => ({ renderWithManipulator: none }));
vi.mock("../apps/mobile/src/stickers/GifPane", () => ({ GifPane: none }));
vi.mock("../apps/mobile/src/stickers/gifs", () => ({ searchGifs: none }));
vi.mock("../apps/mobile/src/settings/controls", () => ({ NoticeStrip: none }));
vi.mock("../apps/mobile/src/site", () => ({ siteOrigin: () => "" }));
vi.mock("../apps/mobile/src/avatar", () => ({ Avatar: none }));
vi.mock("../apps/mobile/src/cosmetics/AvatarFrame", () => ({ AvatarFrame: none }));
vi.mock("../apps/mobile/src/glyphs", () => ({ VerifiedStar: none, HypeIcon: none }));
vi.mock("../apps/mobile/src/motion/Appear", () => ({ Appear: ({ children }: Props) => createElement("div", null, children) }));
vi.mock("../apps/mobile/src/theme", () => ({ base: {}, palette: {}, type: {}, family: {} }));
vi.mock("../apps/mobile/src/safety/SafetyMenu", () => ({ SafetyMenu: none }));
vi.mock("../apps/mobile/src/supabase", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "me" } } }) },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === "delete_comment") return { data: live.deletes, error: null };
      const id = `n${live.rows.length}`;
      live.rows.push({ id, body: String(args.p_body) });
      return { data: id, error: null };
    },
    from: (table: string) => {
      let head = false;
      let one: string | null = null;
      const full = (r: Row) => ({ ...r, user_id: "me", created_at: "2026-12-25T10:00:00Z", parent_id: null, profiles: { username: "me" } });
      const q: Record<string, unknown> = {};
      for (const m of ["is", "order", "limit", "gt", "in"]) q[m] = () => q;
      q.select = (_c: string, o?: { head?: boolean }) => ((head = !!o?.head), q);
      q.eq = (c: string, v: string) => (c === "id" && (one = v), q);
      q.maybeSingle = async () => {
        const r = live.readBack && table === "comments" ? live.rows.find((x) => x.id === one) : null;
        return { data: r ? full(r) : null, error: null };
      };
      q.then = (ok: (v: unknown) => void) =>
        Promise.resolve(
          table !== "comments" ? { data: [], error: null } : head ? (live.counted ? { count: live.rows.length, error: null } : { error: { message: "no" } }) : { data: live.rows.map(full), error: null },
        ).then(ok);
      return q;
    },
  },
}));

const at = (path: string) => import(/* @vite-ignore */ `../apps/mobile/src/${path}`);
const { CommentsView } = await at("comments/CommentsView.tsx");
const marks = (await at("feed/marks.ts")) as typeof import("../apps/mobile/src/feed/marks");

let root: Root;
let host: HTMLElement;
let gone = false;
const card = (kind: "post" | "shot" = "post") => marks.readMark(kind, "p1", "comments");
const open = (target = "post") => act(async () => root.render(createElement(CommentsView, { id: "p1", owner: "me", target })));
const leave = () => act(async () => ((gone = true), root.unmount()));
const title = () => [...host.querySelectorAll("span")].find((s) => s.textContent!.startsWith("Comments"))!.textContent;
const named = (l: string) => host.querySelector<HTMLElement>(`[aria-label="${l}"]`)!;
const words = (l: string) => [...host.querySelectorAll<HTMLElement>("[role=button]")].find((b) => b.textContent === l)!;
async function say(text: string) {
  const input = named("Write a comment") as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => named("Post comment").click());
}
async function deleteFirst() {
  await act(async () => named("Comment options").click());
  await act(async () => words("Delete").click());
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  marks.belongTo(null);
  marks.noteRead(marks.beginRead("me"), "post", [["p1", { comments: 9 }]]);
  live.rows = [{ id: "a", body: "a" }, { id: "b", body: "b" }];
  live.readBack = live.deletes = live.counted = true;
  gone = false;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  if (!gone) await leave();
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the number on the card behind the comments", () => {
  it("is put right as they open, and goes up with each one sent", async () => {
    await open();
    expect([title(), card()]).toEqual(["Comments · 2", 2]);
    await say("three");
    live.readBack = false;
    await say("four");
    expect([title(), card()]).toEqual(["Comments · 4", 4]);
  });

  it("goes down with a delete and back up with Undo", async () => {
    await open();
    await deleteFirst();
    expect([title(), card()]).toEqual(["Comments · 1", 1]);
    await act(async () => words("Undo").click());
    expect([title(), card()]).toEqual(["Comments · 2", 2]);
  });

  it("stays down after leaving, and comes back if the delete was refused by then", async () => {
    await open();
    await deleteFirst();
    await leave();
    expect(card()).toBe(1);
    live.deletes = false;
    root = createRoot(host);
    gone = false;
    await open();
    await deleteFirst();
    await leave();
    expect(card()).toBe(2);
  });

  it("still moves when the comments could not be counted", async () => {
    live.counted = false;
    await open();
    await say("three");
    expect(card()).toBe(10);
  });

  it("a Shot's go to the Shot", async () => {
    await open("shot");
    await say("three");
    expect([card("shot"), card()]).toEqual([3, 9]);
  });
});
