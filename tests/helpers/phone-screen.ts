import { execFileSync } from "node:child_process";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";

/**
 * Runs one of the phone's screens, whole, in jsdom.
 *
 * A screen imports its parts as "@/...", which here means the website's src,
 * so Vitest cannot load one. This bundles the screen with esbuild instead:
 * the modules named in `real` are the phone's own, @hypefy packages are the
 * real ones, and everything else is whatever the test gives in `stubs`. A
 * part nobody gave is a component that draws its children.
 *
 * esbuild runs in a process of its own because it refuses jsdom's Uint8Array.
 */
type Module = Record<string, unknown>;

const BUILD = `
const esbuild = require("esbuild"), path = require("node:path"), fs = require("node:fs");
const { entry, real } = JSON.parse(process.argv[1]);
const src = path.resolve("apps/mobile/src");
const file = (p) => [p + ".ts", p + ".tsx", p + "/index.ts"].find((f) => fs.existsSync(f));
const mine = (p) => (real.includes(p) ? { path: file(path.join(src, p)) } : { path: "@/" + p, external: true });
esbuild.build({
  entryPoints: [entry], bundle: true, write: false, format: "cjs", jsx: "automatic", logLevel: "silent",
  plugins: [{ name: "phone", setup(b) {
    b.onResolve({ filter: /^@\\/|^\\./ }, (a) => {
      if (a.kind === "entry-point") return;
      if (a.path.startsWith("@/")) return mine(a.path.slice(2));
      const at = path.relative(src, path.resolve(a.resolveDir, a.path));
      if (!at.startsWith("..")) return mine(at);
    });
    b.onResolve({ filter: /^@hypefy\\/core\\// }, (a) => ({ path: file(path.resolve("packages/core/src", a.path.slice(13))) }));
    b.onResolve({ filter: /^@hypefy\\/tokens$/ }, () => ({ path: path.resolve("packages/tokens/src/index.ts") }));
    b.onResolve({ filter: /^[a-z@]/ }, (a) => (a.kind === "entry-point" ? undefined : { path: a.path, external: true }));
  } }],
}).then((r) => process.stdout.write(r.outputFiles[0].text), (e) => { console.error(e.message); process.exit(1); });
`;

const Children = ({ children }: { children?: unknown }) =>
  typeof children === "function" ? null : (children as React.ReactNode) ?? null;

/** A module whose every export not given is `Children`. */
function filled(given: Module): Module {
  return new Proxy(given, { get: (m, key) => (key in m ? m[key as string] : key === "__esModule" ? true : Children) });
}

export function phoneScreen(entry: string, real: string[], stubs: Record<string, Module>): Module {
  const code = execFileSync(process.execPath, ["-e", BUILD, JSON.stringify({ entry, real })], {
    encoding: "utf8",
    maxBuffer: 1 << 26,
  });
  const given: Record<string, Module> = { react: React as never, "react/jsx-runtime": jsxRuntime as never };
  const made = new Map<string, Module>();
  const need = (id: string) => {
    if (id in given) return given[id];
    if (!made.has(id)) made.set(id, filled(stubs[id] ?? {}));
    return made.get(id);
  };
  const out = { exports: {} as Module };
  new Function("module", "exports", "require", code)(out, out.exports, need);
  return out.exports;
}

type Props = Record<string, unknown> & { children?: React.ReactNode };
const h = React.createElement;

/** Where the finger is, for a hold that asks. */
const HELD = { nativeEvent: { pageX: 0, pageY: 0, locationX: 0, locationY: 0 } };

/**
 * React Native's parts as plain elements. A Pressable is a button whose hold
 * is a right-click, and words with a tap of their own are an <a>; a FlatList draws its rows in the order given, each marked
 * with its key.
 */
export function reactNative() {
  const app = new Set<(state: string) => void>();
  const box = ({ children, accessibilityLabel }: Props) => h("div", { "aria-label": accessibilityLabel as string }, children);
  // Words that can be tapped are inside a bubble that can: a button may not hold a button.
  const press = ({ children, onPress, onLongPress, accessibilityLabel, disabled }: Props, as = "button") =>
    h(
      as,
      {
        "aria-label": accessibilityLabel as string,
        disabled: !!disabled,
        onClick: (e: React.MouseEvent) => (e.stopPropagation(), (onPress as (() => void) | undefined)?.()),
        onContextMenu: (e: React.MouseEvent) => (e.stopPropagation(), (onLongPress as ((e: unknown) => void) | undefined)?.(HELD)),
      },
      typeof children === "function" ? (children as (s: unknown) => React.ReactNode)({ pressed: false }) : children,
    );
  const AppState = {
    currentState: "active",
    addEventListener: (_: string, fn: (state: string) => void) => (app.add(fn), { remove: () => void app.delete(fn) }),
  };
  const opened: string[] = [];
  const alerts: { title: string; buttons: { text: string; onPress?: () => void }[] }[] = [];
  const native: Module = {
    Alert: { alert: (title: string, _b?: string, buttons: never[] = []) => void alerts.push({ title, buttons }) },
    AppState,
    ActivityIndicator: () => h("i", null, "loading"),
    FlatList: ({ data, renderItem, keyExtractor, ListEmptyComponent, ListHeaderComponent }: Props) =>
      h(
        "section",
        null,
        ListHeaderComponent as React.ReactNode,
        (data as unknown[]).length === 0 && (ListEmptyComponent as React.ReactNode),
        (data as unknown[]).map((item, index) =>
          h(
            "article",
            { key: (keyExtractor as (i: unknown) => string)(item) },
            (renderItem as (r: unknown) => React.ReactNode)({ item, index }),
          ),
        ),
      ),
    KeyboardAvoidingView: box,
    Linking: { openURL: async (url: string) => void opened.push(url) },
    Modal: box,
    Platform: { OS: "android" },
    Pressable: (p: Props) => press(p),
    ScrollView: box,
    StyleSheet: { create: (s: unknown) => s, absoluteFill: {}, hairlineWidth: 1 },
    Text: (p: Props) => (p.onPress ? press(p, "a") : h("span", { "aria-label": p.accessibilityLabel as string }, p.children)),
    TextInput: ({ value, onChangeText, onSubmitEditing, editable, placeholder }: Props) =>
      h("input", {
        value: value as string,
        placeholder: placeholder as string,
        readOnly: editable === false,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => (onChangeText as (t: string) => void)(e.target.value),
        onKeyDown: (e: React.KeyboardEvent) => e.key === "Enter" && (onSubmitEditing as (() => void) | undefined)?.(),
      }),
    View: box,
    useWindowDimensions: () => ({ width: 400, height: 800 }),
  };
  return {
    module: native,
    opened,
    alerts,
    /** The app going to the back, or coming to the front. */
    state(next: "active" | "background") {
      AppState.currentState = next;
      for (const fn of [...app]) fn(next);
    },
  };
}

/** Types into an input the way a person does, so React hears it. */
export function type(input: HTMLInputElement, text: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Supabase's realtime, by hand: what was subscribed to, and a way to say something came. */
export function channels() {
  type Row = Record<string, unknown>;
  type Listener = { event: string; table: string; filter?: string; fn: (p: { new: Row }) => void };
  type Made = { name: string; on: Listener[]; open: boolean; status: ((s: string) => void) | null };
  const all: Made[] = [];
  return {
    all,
    open: () => all.filter((c) => c.open).map((c) => c.name),
    client: {
      channel(name: string) {
        const made: Made = { name, on: [], open: true, status: null };
        all.push(made);
        const chain = {
          made,
          on(_t: string, f: { event: string; table: string; filter?: string }, fn: Listener["fn"]) {
            made.on.push({ event: f.event, table: f.table, filter: f.filter, fn });
            return chain;
          },
          subscribe(fn?: (s: string) => void) {
            made.status = fn ?? null;
            return chain;
          },
        };
        return chain;
      },
      removeChannel: async (chain: { made: Made }) => void (chain.made.open = false),
    },
    /** The server says a channel has joined: at first, and after each drop. */
    joined: () => all.filter((c) => c.open).forEach((c) => c.status?.("SUBSCRIBED")),
    say(event: string, table: string, row: Row = {}) {
      for (const c of all) if (c.open) for (const l of c.on) if (l.table === table && (l.event === event || l.event === "*")) l.fn({ new: row });
    },
  };
}
