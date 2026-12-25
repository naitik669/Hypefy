// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VAULT_HINT, firstHide } from "../packages/core/src/chat-lock";

/**
 * 25 Dec 2026: "cant access the vault in chat in android app". The phone had
 * hidden the chat as asked; nothing had said that the Vault has no button,
 * or how to open it. Now hiding the first chat says so, on both clients.
 */
type Props = Record<string, unknown> & { children?: ReactNode };
const live = vi.hoisted(() => ({ kept: null as string | null, error: null as { message: string } | null }));
const plainSheet = ({ open, title, children, footer }: Props) =>
  open ? createElement("div", { "data-sheet": title }, children, footer as ReactNode) : null;

vi.mock("react-native", () => ({
  Pressable: ({ children, onPress }: Props) => createElement("button", { onClick: onPress as never }, children),
  StyleSheet: { create: (s: unknown) => s },
  Text: ({ children }: Props) => createElement("span", null, children),
  View: ({ children }: Props) => createElement("div", null, children),
}));
vi.mock("../apps/mobile/node_modules/react/index.js", async () => await import("react"));
vi.mock("../apps/mobile/src/theme", () => ({ family: {}, palette: {}, type: {} }));
vi.mock("../apps/mobile/src/library/Sheet", () => ({ Sheet: plainSheet }));
vi.mock("../apps/mobile/src/spotlight/files", () => ({
  deviceFiles: { read: async () => live.kept, write: async (_: string, t: string) => void (live.kept = t) },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {}, back() {} }) }));
vi.mock("@/lib/safe-back", () => ({ safeBack: () => {} }));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => () => {} }));
vi.mock("@/components/ui/BottomSheet", () => ({ BottomSheet: plainSheet }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async () => ({ data: null, error: live.error }) }) }));

const at = (path: string) => import(/* @vite-ignore */ path);
let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? "";
const click = (label: string) =>
  act(async () => {
    const b = [...host.querySelectorAll("button")].find((x) => x.textContent?.trim() === label);
    if (!b) throw new Error(`no ${label} in ${text()}`);
    b.click();
  });
beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  live.kept = null;
  live.error = null;
  localStorage.clear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("the first chat hidden", () => {
  it("is told once per device, and told again when it cannot be remembered", async () => {
    const store = { read: async () => live.kept, write: async (_: string, t: string) => void (live.kept = t) };
    expect(await firstHide(store)).toBe(true);
    expect(await firstHide(store)).toBe(false);
    const broken = { read: async () => null, write: async () => Promise.reject(new Error("full")) };
    expect(await firstHide(broken)).toBe(true);
    expect(await firstHide(broken)).toBe(true);
  });

  for (const [client, path] of [
    ["the phone", "../apps/mobile/src/vault/VaultHint.tsx"],
    ["the website", "../src/components/vault/VaultHint.tsx"],
  ]) {
    it(`${client} says both ways in, and Got it puts it away`, async () => {
      const { useVaultHint } = await at(path);
      let hidden!: () => Promise<void>;
      const Host = () => {
        const got = useVaultHint();
        // eslint-disable-next-line react-hooks/globals
        hidden = got.hidden;
        return got.hint;
      };
      await act(async () => root.render(createElement(Host)));
      expect(text()).toBe("");
      await act(async () => hidden());
      expect(host.querySelector("[data-sheet]")?.getAttribute("data-sheet")).toBe("Hidden in your Vault");
      expect(text()).toContain("Pull the list down and keep holding until the lock fills.");
      expect(text()).toContain("Type your PIN into search, then press Enter or the search key.");
      await click(VAULT_HINT.done);
      expect(text()).toBe("");
      await act(async () => hidden());
      expect(text()).toBe("");
    });
  }

  const chats = [{ id: "a", name: "Maya", hue: 1, avatarUrl: null, isGroup: false }];
  const hide = async (job: string, verb: string) => {
    const { VaultHeader } = await import("@/components/vault/VaultHeader");
    await act(async () => root.render(createElement(VaultHeader, { level: "locked", here: chats, outside: chats })));
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="More options"]')!.click());
    await click(job);
    await act(async () => host.querySelector<HTMLButtonElement>('[role="checkbox"]')!.click());
    await click(verb);
  };
  it("the website's three dots say it after hiding, not after locking or a refusal", async () => {
    await hide("Add chats", "Lock 1 chat");
    expect(text()).not.toContain(VAULT_HINT.intro);
    live.error = { message: "PIN needed" };
    await hide("Hide chats", "Hide 1 chat");
    expect(text()).not.toContain(VAULT_HINT.intro);
    live.error = null;
    await hide("Hide chats", "Hide 1 chat");
    expect(text()).toContain(VAULT_HINT.intro);
  });

  const code = (path: string) => readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  it("both lists say it once a chat has been hidden from the hold menu", () => {
    const web = code("src/components/messages/MessagesInbox.tsx");
    const step = web.slice(web.indexOf("async function setLevel("), web.indexOf("async function tryVaultPin("));
    expect(step).toMatch(/router\.refresh\(\);\s*if \(next === "hidden"\) void tellWayIn\(\);\s*\}/);
    expect(web).toMatch(/\{vaultHint\}\s*\{pinFor && \(/);
    const phone = code("apps/mobile/app/(tabs)/messages.tsx");
    const move = phone.slice(phone.indexOf("const moveTo = "), phone.indexOf("const setFlag = "));
    expect(move).toMatch(/await reload\(\);[\s\S]*if \(next === "hidden"\) await tellWayIn\(\);/);
    expect(phone).toMatch(/\{vaultHint\}\s*<NoticeStrip/);
  });
  it("the phone's three dots say it too, after the list has loaded again", () => {
    expect(code("apps/mobile/src/vault/VaultHeader.tsx")).toMatch(/if \(moved > 0\) onMoved\(spec\.to\);/);
    expect(code("apps/mobile/app/(tabs)/messages.tsx")).toMatch(
      /onMoved=\{\(to\) => void reload\(\)\.then\(\(\) => \(to === "hidden" \? tellWayIn\(\) : undefined\)\)\}/,
    );
  });
});
