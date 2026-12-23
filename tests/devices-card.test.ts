// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

/** "Where you're signed in" on the web, mounted and pressed. */

const server = vi.hoisted(() => ({
  log: [] as string[],
  rows: [] as { id: string; label: string | null; last_active: string; is_current: boolean }[],
  listFails: false,
  endFails: false,
}));

vi.mock("@/lib/push", () => ({ tagPush: async (_: unknown, id: string) => void server.log.push(`tag ${id}`) }));
vi.mock("@/lib/e2ee/store", () => ({ forgetAllIdentitiesExcept: async (id: string) => void server.log.push(`forget but ${id}`) }));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => (text: string) => void server.log.push(`toast ${text}`) }));
// Like the real one, it does not close itself: the card has to.
vi.mock("@/components/ui/ConfirmDialog", () => ({
  ConfirmDialog: (p: { open: boolean; title: string; body: string; onConfirm: () => void }) =>
    p.open ? createElement("button", { "data-confirm": p.body, onClick: p.onConfirm }, p.title) : null,
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "me" } } }) },
    rpc: async (fn: string, args?: { p_session_id: string }) => {
      server.log.push(args ? `${fn} ${args.p_session_id}` : fn);
      if (fn === "list_my_sessions") return server.listFails ? { data: null, error: {} } : { data: server.rows, error: null };
      if (server.endFails) return { data: null, error: {} };
      server.rows = server.rows.filter((r) => (args ? r.id !== args.p_session_id : r.is_current));
      return { data: true, error: null };
    },
  }),
}));
import { SessionsCard } from "@/components/settings/SessionsCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const row = (id: string, label: string, is_current = false) => ({ id, label, is_current, last_active: new Date().toISOString() });
const open = () => act(async () => root.render(createElement(SessionsCard)));
const buttons = () => [...host.querySelectorAll("button")];
const press = async (name: string) => {
  const b = buttons().find((x) => x.getAttribute("aria-label") === name || x.textContent === name);
  if (!b) throw new Error(`no button "${name}" in: ${host.textContent}`);
  await act(async () => b.click());
};

beforeEach(() => {
  server.log = [];
  server.listFails = server.endFails = false;
  server.rows = [row("a", "Chrome on Windows", true), row("b", "Hypefy on Android"), row("c", "Safari on Mac")];
  localStorage.setItem("hypefy_accounts", "[]");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("where you're signed in", () => {
  it("lists the devices, with no sign out on this one", async () => {
    await open();
    expect([...host.querySelectorAll("li")].map((l) => l.querySelector("button")?.getAttribute("aria-label") ?? null)).toEqual([
      null,
      "Sign out Hypefy on Android",
      "Sign out Safari on Mac",
    ]);
    expect(host.querySelector("li")?.textContent).toContain("This device, active now");
  });

  it("asks, ends that one, and reads the list again", async () => {
    await open();
    await press("Sign out Hypefy on Android");
    expect(server.log).toEqual(["list_my_sessions"]);
    expect(host.querySelector("[data-confirm]")?.getAttribute("data-confirm")).toMatch(/^Hypefy on Android will/);
    await press("Sign out this device?");
    expect(server.log).toEqual(["list_my_sessions", "end_my_session b", "toast Signed out", "list_my_sessions"]);
    expect(host.textContent).not.toContain("Hypefy on Android");
    expect(host.querySelector("[data-confirm]")).toBeNull();
  });

  it("says so when it could not, and keeps the line", async () => {
    server.endFails = true;
    await open();
    await press("Sign out Hypefy on Android");
    await press("Sign out this device?");
    expect(server.log).toContain("toast Couldn't sign out that device");
    expect(host.textContent).toContain("Hypefy on Android");
  });

  it("everywhere else: claims this browser's alerts first, then clears the saved accounts", async () => {
    await open();
    await press("Sign out everywhere else");
    await press("Sign out everywhere else?");
    expect(server.log).toEqual([
      "list_my_sessions", "tag me", "end_other_sessions", "forget but me", "list_my_sessions", "toast Signed out everywhere else",
    ]);
    expect(localStorage.getItem("hypefy_accounts")).toBeNull();
    // One device left, so there is nothing else to sign out.
    expect(buttons()).toHaveLength(0);
  });

  it("everywhere else, refused: the saved accounts stay", async () => {
    server.endFails = true;
    await open();
    await press("Sign out everywhere else");
    await press("Sign out everywhere else?");
    expect(server.log).toContain("toast Couldn't sign out the other devices");
    expect(localStorage.getItem("hypefy_accounts")).toBe("[]");
  });

  it("a list that could not be read says so, and still offers the way out", async () => {
    server.listFails = true;
    await open();
    expect(host.textContent).toContain("Couldn't load your devices.");
    expect(buttons().map((b) => b.textContent)).toContain("Sign out everywhere else");
    server.listFails = false;
    await press("Try again");
    expect(host.querySelectorAll("li")).toHaveLength(3);
  });

  it("a long list starts short", async () => {
    server.rows = [row("a", "Chrome on Windows", true), ..."bcdef".split("").map((id) => row(id, "Safari on Mac"))];
    await open();
    expect(host.querySelectorAll("li")).toHaveLength(4);
    await press("Show all 6 devices");
    expect(host.querySelectorAll("li")).toHaveLength(6);
  });
});
