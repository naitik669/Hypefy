import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  ROW_FILTERS,
  inboxSections,
  isUnreadRow,
  tabCounts,
  unreadBadge,
} from "../apps/mobile/src/messages/inbox-view";
import type { InboxRow } from "../apps/mobile/src/messages/load";

/*
 * The phone's Messages screen against the web's (MessagesHeader.tsx,
 * MessagesInbox.tsx). Naitik, 14 Dec 2026: "we need pixel to pixel
 * accuracy". The rules are driven; the look is read from source, with the
 * web class each value copies read alongside it.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function styleBlock(src: string, key: string): string {
  const m = src.match(new RegExp(`\\n\\s*${key}: \\{([^}]*)\\}`));
  return m ? m[1] : "";
}

const WEB_INBOX = code("src/components/messages/MessagesInbox.tsx");
const WEB_HEADER = code("src/components/messages/MessagesHeader.tsx");
const WEB_TITLE = code("src/components/messages/AccountDropdown.tsx");
const PHONE = code("apps/mobile/app/(tabs)/messages.tsx");

let n = 0;
function row(over: Partial<InboxRow> = {}): InboxRow {
  n += 1;
  return {
    id: `c${n}`,
    type: "direct",
    title: null,
    last_message_at: null,
    other: null,
    lastBody: null,
    lastKind: null,
    lastAt: null,
    lastSenderId: null,
    lastMine: false,
    lastSenderName: null,
    unread: 0,
    isRequest: false,
    muted: false,
    pinned: false,
    ...over,
  };
}

describe("the inbox's rules are the web's", () => {
  const read = row({ title: "Read" });
  const unread = row({ title: "Unread", unread: 3 });
  const muted = row({ title: "Muted", unread: 5, muted: true });
  const pinned = row({ title: "Pinned", pinned: true });
  const request = row({ title: "Stranger", unread: 1, isRequest: true });
  const group = row({ title: "Crew", type: "group" });
  const all = [read, unread, muted, pinned, request, group];

  it("a muted chat is never unread", () => {
    expect(isUnreadRow(muted)).toBe(false);
    expect(isUnreadRow(unread)).toBe(true);
  });

  it("counts unread and requests as the tabs do", () => {
    expect(tabCounts(all)).toEqual({ unread: 1, requests: 1 });
  });

  it("All: pinned under their heading, then unread, then the rest; no requests", () => {
    const s = inboxSections(all, "all", new Set(), "");
    expect(s.pinned.map((r) => r.title)).toEqual(["Pinned"]);
    expect(s.rest.map((r) => r.title)).toEqual(["Unread", "Read", "Muted", "Crew"]);
  });

  it("Unread and Requests hold only their own", () => {
    expect(inboxSections(all, "unread", new Set(), "").rest.map((r) => r.title)).toEqual(["Unread"]);
    expect(inboxSections(all, "requests", new Set(), "").rest.map((r) => r.title)).toEqual(["Stranger"]);
  });

  it("filters and search narrow the list", () => {
    expect(inboxSections(all, "all", new Set(["groups"] as const), "").rest.map((r) => r.title)).toEqual(["Crew"]);
    expect(inboxSections(all, "all", new Set(["muted"] as const), "").rest.map((r) => r.title)).toEqual(["Muted"]);
    const dev = row({ title: null, other: { id: "u", display_name: "Dev", username: "devraj" } as never });
    expect(inboxSections([read, dev], "all", new Set(), "RAJ").rest).toEqual([dev]);
  });

  it("the filter menu has the web's three, in its order and words", () => {
    const web = WEB_INBOX.slice(WEB_INBOX.indexOf("const ROW_FILTERS"), WEB_INBOX.indexOf("export type InboxRow"));
    const labels = [...web.matchAll(/(\w+): \{ label: "([^"]+)"/g)].map((m) => [m[1], m[2]]);
    expect(Object.entries(ROW_FILTERS).map(([k, v]) => [k, v.label])).toEqual(labels);
  });

  it("the count pill caps at 9+", () => {
    expect(WEB_INBOX).toContain('const label = count > 9 ? "9+" : String(count);');
    expect(unreadBadge(9)).toBe("9");
    expect(unreadBadge(10)).toBe("9+");
  });
});

describe("the Messages screen looks like the web's", () => {
  it("its own header: 64 tall plus the notch, the 28px title, the lime squircle", () => {
    expect(WEB_HEADER).toContain("h-[calc(4rem+var(--sat))]");
    expect(PHONE).toMatch(/height: 64 \+ top, paddingTop: top/);
    expect(WEB_TITLE).toContain("text-[28px] font-extrabold leading-tight tracking-tight");
    expect(styleBlock(PHONE, "headerTitle")).toMatch(/fontFamily: family\.extrabold,\s*fontSize: 28,\s*lineHeight: 35,\s*letterSpacing: -0\.7/);
    expect(WEB_HEADER).toContain("rounded-[14px] bg-accent text-accent-ink");
    expect(WEB_HEADER).toContain("<Plus size={22} strokeWidth={2.75} />");
    expect(styleBlock(PHONE, "newBtn")).toMatch(/width: 40,\s*height: 40,\s*borderRadius: 14,\s*backgroundColor: palette\.accent/);
    expect(PHONE).toMatch(/<Plus size=\{22\} strokeWidth=\{2\.75\} color=\{palette\.accentInk\} \/>/);
    // Home's "Hypefy." bar is not drawn over it.
    expect(code("apps/mobile/app/(tabs)/_layout.tsx")).toMatch(/d\.href !== "\/messages"/);
  });

  it("search is h-11 rounded-2xl on surface, with the sliders square beside it", () => {
    expect(WEB_INBOX).toContain("flex h-11 min-w-0 flex-1 items-center gap-2 rounded-2xl border border-border bg-surface px-3.5");
    expect(WEB_INBOX).toContain('placeholder="Search messages"');
    expect(styleBlock(PHONE, "search")).toMatch(/height: 44,[\s\S]*borderRadius: 16,[\s\S]*paddingHorizontal: 14/);
    expect(PHONE).toContain('placeholder="Search messages"');
    expect(styleBlock(PHONE, "filterBtn")).toMatch(/width: 44,\s*height: 44,\s*borderRadius: 16/);
  });

  it("tabs are rounded-[14px] px-4 py-1.5 pills, lime when on", () => {
    expect(WEB_INBOX).toContain("rounded-[14px] px-4 py-1.5 text-sm font-semibold");
    expect(styleBlock(PHONE, "tab")).toMatch(/borderRadius: 14,\s*paddingHorizontal: 16,\s*paddingVertical: 6/);
    expect(styleBlock(PHONE, "tabOn")).toMatch(/backgroundColor: palette\.accent/);
  });

  it("a row: 52 rounded-2xl photo, px-4 py-3, time in faint xs, the lime count pill", () => {
    expect(WEB_INBOX).toMatch(/<AvatarFrame wearer=\{r\.cosmetics\} size=\{52\}>/);
    expect(WEB_INBOX).toContain('className="rounded-2xl"');
    expect(PHONE).toMatch(/<Avatar name=\{title\}[^>]*size=\{52\}[^>]*radius=\{16\} \/>/);
    expect(styleBlock(PHONE, "rowPadded")).toMatch(/paddingHorizontal: 16, paddingVertical: 12/);
    expect(WEB_INBOX).toContain('<span className="text-xs text-faint">{timeAgo(r.lastAt)}</span>');
    expect(styleBlock(PHONE, "when")).toMatch(/color: palette\.faint,[^}]*fontSize: type\.xs/);
    expect(WEB_INBOX).toContain("flex h-5 min-w-[20px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-black");
    expect(styleBlock(PHONE, "badge")).toMatch(/minWidth: 20,\s*height: 20,\s*paddingHorizontal: 4,\s*borderRadius: 10/);
  });

  it("a request is answered with the web's three calls", () => {
    for (const fn of ["approve_message_request", "leave_conversation", "block_message_request"]) {
      expect(WEB_INBOX).toContain(`supabase.rpc("${fn}"`);
    }
    expect(PHONE).toMatch(/onApprove=\{\(\) => void answer\(item\.row\.id, "approve_message_request"\)\}/);
    expect(PHONE).toMatch(/onDecline=\{\(\) => void answer\(item\.row\.id, "leave_conversation"\)\}/);
    expect(PHONE).toMatch(/onPress: \(\) => void answer\(id, "block_message_request"\)/);
    expect(PHONE).toMatch(/await supabase\.rpc\(fn, \{ p_conversation_id: id \}\)/);
  });
});
