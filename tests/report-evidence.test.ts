import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { act, createElement as h, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { REPORT_LABELS, submitReport, type SafetyClient } from "@hypefy/core/safety";
import { hasNoActor, NEVER_GROUP } from "@hypefy/core/notif-group";
import { notifTarget, parseWebHref, webHref } from "@hypefy/core/notif-target";
import { elsewhere, mobileRoute, webPage } from "../apps/mobile/src/notifications/route";
import { safetyRows, sendSafetyReport } from "../apps/mobile/src/safety/menu";
import { evidenceView, type Evidence } from "@/lib/report-evidence";
import { detailKind, openLabel } from "@/lib/activity-detail";

/**
 * Reporting a Spotlight page, judging what was reported, and being told
 * something was removed (0246). The database's half is held by
 * report-evidence-db.test.ts; this drives the clients'.
 */

const rpc = vi.fn<(fn: string, args: Record<string, unknown>) => Promise<{ data: null; error: { message: string } | null }>>();
const insert = vi.fn();
const client = { rpc, from: () => ({ insert }) } as unknown as SafetyClient;
vi.mock("@/lib/supabase/client", () => ({ createClient: () => client }));
const toast = vi.fn();
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => toast }));

// The page is only ever put back where it was; jsdom cannot scroll.
window.scrollTo = () => {};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
/** Draws it on the page, sheets that portal to the body included. */
async function draw(el: ReactElement) {
  const at = document.body.appendChild(document.createElement("div"));
  root = createRoot(at);
  await act(async () => root!.render(el));
}
/** The element whose own words are exactly these. */
const find = (words: string) =>
  [...document.body.querySelectorAll<HTMLElement>("*")].find((e) =>
    [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim() === words),
  );
const press = (words: string) => act(async () => (find(words)!.closest("button") as HTMLElement).click());
const alertText = () => document.body.querySelector('[role="alert"]')?.textContent ?? null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.resetAllMocks();
});

/** Source with comments and imports gone, so neither can satisfy a check. */
const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import[\s\S]*?;\s*$/gm, "");

const AT = "2026-12-25T09:00:00.123456+00:00";

describe("reporting a Spotlight page", () => {
  it("names the page by its writer and its exact moment, and never inserts a row itself", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const out = await submitReport(client, {
      reporterId: "me", targetType: "spotlight_page", targetId: "ann", writtenAt: AT, reason: "Spam", details: " x ",
    });
    expect(out).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("report_spotlight_page", { p_owner: "ann", p_written_at: AT, p_reason: "Spam", p_details: "x" });
    expect(insert).not.toHaveBeenCalled();
  });

  it("says so when the page has come down, and when nobody said which page", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "That page is no longer up." } });
    const input = { reporterId: "me", targetType: "spotlight_page" as const, targetId: "ann", reason: "Spam" };
    expect(await submitReport(client, { ...input, writtenAt: AT })).toEqual({ ok: false, error: "That page is no longer up." });
    rpc.mockClear();
    expect((await submitReport(client, input)).ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("goes the same way from the phone's sheet", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const target = { type: "spotlight_page" as const, id: "ann", authorId: "ann", username: "ann", writtenAt: AT };
    await sendSafetyReport(client, { target, viewerId: "me", reason: "Spam" });
    expect(rpc).toHaveBeenCalledWith("report_spotlight_page", { p_owner: "ann", p_written_at: AT, p_reason: "Spam", p_details: null });
    expect(safetyRows(target, "me")[0].label).toBe("Report Spotlight page");
    expect(REPORT_LABELS.spotlight_page).toBe("Spotlight page");
  });

  it("the website's sheet says a failure, keeps the reason picked, and can be tried again", async () => {
    const { ReportSheet } = await import("@/components/ui/ReportSheet");
    rpc.mockResolvedValueOnce({ data: null, error: { message: "That page is no longer up." } });
    await draw(h(ReportSheet, { open: true, onClose: () => {}, targetType: "spotlight_page", targetId: "ann", writtenAt: AT, currentUserId: "me" }));
    await press("Spam");
    await press("Submit report");
    expect(alertText()).toBe("That page is no longer up.");
    rpc.mockResolvedValueOnce({ data: null, error: null });
    await press("Submit report");
    expect(find("Thanks for reporting")).toBeTruthy();
    expect(alertText()).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("stops the clock and the arrow keys while the website's sheet is open", () => {
    const web = code("src/components/diary/DiaryStories.tsx");
    expect(web).toMatch(/const paused = held \|\| typing \|\| reporting;/);
    expect(web).toMatch(/if \(typing \|\| reporting\) return;/);
    expect(web).toMatch(/<ReportSheet\s+open=\{reporting\}[\s\S]*?targetType="spotlight_page"\s+targetId=\{entry\.userId\}\s+writtenAt=\{entry\.createdAt\}/);
  });

  it("the phone's full screen steps aside for the sheet, and comes back to the same page", () => {
    expect(code("apps/mobile/src/spotlight/Stories.tsx")).toMatch(/onPress=\{\(\) => onReport\(index\)\}/);
    const phone = code("apps/mobile/app/messages/spotlight.tsx");
    expect(phone).toMatch(/\{storyAt !== null && !reporting && others\.length > 0 && \(/);
    expect(phone).toMatch(/onReport=\{\(i\) => \{\s*setStoryAt\(i\);\s*setReporting\(others\[i\]\);\s*\}\}/);
    expect(phone).toMatch(/startAt="report"\s+onClose=\{\(\) => setReporting\(null\)\}/);
    expect(phone).toMatch(/writtenAt: reporting\.createdAt,/);
  });
});

describe("being told something was removed", () => {
  const removed = { type: "content_removed", target_type: "post", target_id: "p1", actor: null };

  it("leads to how to appeal, not to a post that is gone", () => {
    expect(notifTarget(removed)).toEqual({ kind: "appeal" });
    expect(webHref({ kind: "appeal" })).toBe("/grievance");
    expect(parseWebHref("/grievance")).toEqual({ kind: "appeal" });
    expect(detailKind("content_removed", { kind: "appeal" })).toBe("plain");
    expect(openLabel({ kind: "appeal" })).toBe("How to appeal");
  });

  it("leads back to the thing when it was put back", () => {
    expect(notifTarget({ ...removed, type: "content_restored" })).toEqual({ kind: "post", id: "p1" });
  });

  it("opens the website's page from the phone, from the row and from a push", () => {
    expect(mobileRoute({ kind: "appeal" })).toBeNull();
    expect(webPage({ kind: "appeal" })).toBe("/grievance");
    expect(webPage({ kind: "moderation" })).toBeNull();
    // It opens, so it does not also say to go and find it.
    expect(elsewhere({ kind: "appeal" })).toBe(false);
    expect(code("apps/mobile/app/notifications.tsx")).toMatch(
      /const main = !route && !page \? \([\s\S]*?onPress=\{\(\) => \(page \? void Linking\.openURL\(`\$\{siteOrigin\(\)\}\$\{page\}`\) : router\.push\(route as never\)\)\}/,
    );
    expect(code("apps/mobile/src/notifications/taps.ts")).toMatch(
      /if \(page\) \{\s*void Linking\.openURL\(`\$\{siteOrigin\(\)\}\$\{page\}`\);\s*return;\s*\}/,
    );
  });

  it("names nobody, and is never folded into another row", () => {
    for (const type of ["content_removed", "content_restored"]) {
      expect(hasNoActor(type), type).toBe(true);
      expect(NEVER_GROUP.has(type), type).toBe(true);
    }
    // The push's default line would open with "Someone: ".
    expect(code("src/app/api/push/route.ts")).toMatch(/case type === "content_removed":\s*return \{ title: "Hypefy", body: body \?\?/);
    expect(code("src/app/api/push/route.ts")).toMatch(/case type === "content_restored":\s*return \{ title: "Hypefy", body: body \?\?/);
  });
});

const said = (over: Partial<Evidence>): Evidence => ({ kind: "text", body: null, metadata: {}, image_url: null, said_at: AT, ...over });
const FILE = "https://x.supabase.co/storage/v1/object/public/chat-media/ann/a.jpg";

describe("what an admin is shown", () => {
  it("each kind of message as what it is, never as raw JSON or an address", () => {
    expect(evidenceView(said({ body: "hello" }))).toMatchObject({ text: "hello", label: null });
    expect(evidenceView(said({ kind: "image", body: FILE }))).toMatchObject({ text: null, photos: [FILE] });
    expect(evidenceView(said({ kind: "video", body: FILE }))).toMatchObject({ text: null, videos: [FILE] });
    expect(evidenceView(said({ kind: "voice", body: JSON.stringify({ url: FILE, duration: 4 }) })).voice).toEqual({ url: FILE, duration: 4, peaks: undefined });
    expect(evidenceView(said({ kind: "document", body: JSON.stringify({ url: FILE, name: "a.pdf" }) })).file).toEqual({ url: FILE, name: "a.pdf" });
    expect(evidenceView(said({ kind: "album", body: JSON.stringify({ caption: "us", items: [{ url: FILE, type: "image" }, { url: "v", type: "video" }] }) }))).toMatchObject({
      text: "us", photos: [FILE], videos: ["v"],
    });
    expect(evidenceView(said({ kind: "post", metadata: { post_id: "p1" } }))).toMatchObject({ label: "Shared a post", shared: "/p/p1" });
    expect(evidenceView(said({ kind: "shot", metadata: { shot_id: "s1" } }))).toMatchObject({ label: "Shared a Shot", shared: "/shots/s1" });
    expect(evidenceView(said({ kind: "poll", body: "Tea?" })).label).toBe("Poll: Tea?");
    expect(
      evidenceView(said({ kind: "spotlight_page", body: "hi", image_url: "p", metadata: { track: { title: "Song", artist: "Who" } } })),
    ).toMatchObject({ text: "hi", photos: ["p"], label: "Song: Song · Who" });
  });

  it("something for every body it cannot read", () => {
    for (const kind of ["image", "video", "voice", "document", "album", "sticker", "oneshot", "text2"]) {
      const v = evidenceView(said({ kind, body: null, metadata: null }));
      expect(v.label ?? "", kind).not.toBe("");
    }
  });
});

describe("the reports queue", () => {
  const row = (over: Record<string, unknown>) => ({
    id: "r1", table: "message_reports" as const, targetType: "message", targetId: "m1", reason: "Spam", details: null, status: "open",
    at: AT, reporter: "bob", authorId: "ann", authorUsername: "ann", evidence: said({ body: "send me your card" }), ...over,
  });
  async function queue(over: Record<string, unknown> = {}, props: Record<string, unknown> = {}) {
    const { ReportsQueue } = await import("@/components/admin/ReportsQueue");
    await draw(h(ReportsQueue, { rows: [row(over)] as never, ...props }));
  }

  it("shows the message on its row, with no link into a chat the admin is not in", async () => {
    await queue();
    expect(find("send me your card")).toBeTruthy();
    expect(find("View target")).toBeUndefined();
    expect(find("Suspend")).toBeTruthy();
  });

  it("removing a message names its report, so the report closes", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await queue();
    await press("Remove");
    expect(rpc).toHaveBeenCalledWith("admin_remove_content", { p_target_type: "message", p_target_id: "m1", p_reason: "Spam", p_report_id: "r1" });
    expect(find("resolved")).toBeTruthy();
  });

  it("takes a Spotlight page down by its report, and offers no Restore", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await queue({ table: "reports", targetType: "spotlight_page", evidence: said({ kind: "spotlight_page", body: "my page" }) });
    expect(find("Spotlight page")).toBeTruthy();
    await press("Remove");
    expect(rpc).toHaveBeenCalledWith("admin_remove_spotlight_page", { p_report_id: "r1", p_reason: "Spam" });
    expect(find("Content removed")).toBeTruthy();
    expect(find("Restore")).toBeUndefined();
  });

  it("offers no Remove for what is already gone, and still shows what it said", async () => {
    await queue({ targetId: "", gone: true });
    expect(find("Remove")).toBeUndefined();
    expect(find("send me your card")).toBeTruthy();
  });

  it("says when the copy could not be read, rather than showing a report about nothing", async () => {
    await queue({ evidence: null }, { evidenceFailed: true });
    expect(find("Couldn't load what was reported. Reload to try again.")).toBeTruthy();
  });
});
