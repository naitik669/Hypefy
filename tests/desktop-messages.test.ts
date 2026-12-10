import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { inboxPaneShownOn } from "@/components/messages/DesktopInboxPane";

/**
 * Messages in two panes on a desktop (9 Dec audit). Which pages get the pane
 * is a function, so it is driven; the CSS and JSX are read with comments
 * stripped. The geometry was measured against the built CSS in a browser.
 */
const strip = (src: string) =>
  src.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const read = (f: string) => strip(readFileSync(f, "utf8"));

describe("which pages show the chat list beside them", () => {
  it("the inbox and an open chat", () => {
    expect(inboxPaneShownOn("/messages")).toBe("inbox");
    expect(inboxPaneShownOn("/messages/6c1f0a2e-0000-4000-8000-000000000000")).toBe("chat");
  });
  it("not the pages beside them, nor a chat's own info and media", () => {
    for (const p of ["/messages/new", "/messages/vault", "/messages/locked", "/messages/diary", "/messages/spotlight", "/messages/pages"])
      expect(inboxPaneShownOn(p), p).toBeNull();
    expect(inboxPaneShownOn("/messages/abc/info")).toBeNull();
    expect(inboxPaneShownOn("/messages/abc/media")).toBeNull();
    expect(inboxPaneShownOn("/home")).toBeNull();
    expect(inboxPaneShownOn("/messagesx")).toBeNull();
  });
});

describe("the two panes", () => {
  const css = read("src/app/globals.css");
  it("are hidden everywhere but a desktop with a mouse", () => {
    expect(css).toMatch(/\[data-inbox-pane\],\s*\[data-inbox-empty\] \{\s*display: none;\s*\}/);
    const at = css.indexOf("[data-inbox-pane]:not([hidden]),");
    expect(css.slice(css.lastIndexOf("@media", at), at)).toMatch(/^@media \(min-width: 1024px\) and \(pointer: fine\) \{\s*$/);
  });
  it("put the chat beside the list and hide the inbox page's own copy", () => {
    const at = css.indexOf("[data-inbox-pane]:not([hidden]),");
    const block = css.slice(at, css.indexOf("\n}\n", at));
    expect(block).toMatch(/:root:has\(\[data-inbox-pane\]:not\(\[hidden\]\)\) \[data-inbox-page\] \{\s*display: none;\s*\}/);
    const chat = block.slice(block.indexOf("[data-chat-view] {"));
    expect(chat).toContain("left: calc(var(--sidenav-w) + 360px);");
    expect(chat).toContain("right: 0;");
    expect(chat).toContain("max-width: none;");
    expect(read("src/components/messages/RealChatView.tsx")).toContain('<div data-chat-view className="fixed inset-0');
    expect(read("src/app/(app)/messages/(inbox)/page.tsx")).toContain("<div data-inbox-page>");
  });
  it("draw the list 360 wide beside the rail, hidden off the inbox and chats", () => {
    const pane = read("src/components/messages/DesktopInboxPane.tsx");
    expect(pane).toContain("hidden={shown === null}");
    expect(pane).toContain("fixed inset-y-0 left-[var(--sidenav-w)] z-40 w-[360px]");
    expect(pane).toContain('{shown === "inbox" && (');
  });
  it("cost a phone nothing: the layout skips the list for a handheld agent", () => {
    const layout = read("src/app/(app)/messages/layout.tsx");
    const skip = layout.indexOf("if (HANDHELD.test(ua)) return <>{children}</>;");
    expect(skip).toBeGreaterThan(-1);
    expect(skip).toBeLessThan(layout.indexOf("loadInboxRows(supabase"));
    expect(layout).toContain("const HANDHELD = /Mobi|Android|iPhone|iPad|iPod/i;");
  });
  it("give the list today's UpDates, as the phone's inbox has, but not the floating Spotlight card", () => {
    const layout = read("src/app/(app)/messages/layout.tsx");
    expect(layout).toMatch(/supabase\.rpc\("get_notes"\)/);
    const inbox = layout.slice(layout.indexOf("<MessagesInbox"), layout.indexOf("/>", layout.indexOf("<MessagesInbox")));
    expect(inbox).toMatch(/\bpages=\{pages\}/);
    expect(inbox).toMatch(/\bme=\{\{/);
    expect(inbox).toMatch(/\bfloatingPages=\{false\}/);
    expect(layout).toMatch(/const pages = toDiaryEntries\(\(tolerate\(notesRes,/);
    // The inbox draws the card only when asked, and by default still does.
    const list = read("src/components/messages/MessagesInbox.tsx");
    // Every place it is drawn (the empty inbox too) asks first.
    const all = list.match(/<FloatingPages\b/g)?.length ?? 0;
    expect(all).toBeGreaterThan(0);
    expect(list.split("{floatingPages && <FloatingPages pages={pages} />}").length - 1).toBe(all);
    expect(list).toMatch(/floatingPages = true,/);
  });
  it("scroll the list with a thin, faint bar rather than the system's wide one", () => {
    const pane = read("src/components/messages/DesktopInboxPane.tsx");
    const cls = pane.match(/data-inbox-pane[\s\S]*?className="([^"]+)"/)?.[1].split(" ") ?? [];
    expect(cls).toEqual(expect.arrayContaining(["overflow-y-auto", "[scrollbar-width:thin]", "[scrollbar-color:rgba(255,255,255,0.14)_transparent]"]));
  });
});
