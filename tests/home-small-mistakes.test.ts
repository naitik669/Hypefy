import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HELD_ARM_MS } from "@hypefy/core/held-comment";
import { rpcErrorText } from "@hypefy/core/rpc-error-text";

/**
 * The last of the Home audit's findings, all small and all real.
 *
 * A comment failing on a dropped connection answered "TypeError: Failed to
 * fetch". An unfollow said nothing at all. Home tapped while on Home did
 * nothing. The star on a comment was 13 pixels of target. And on a phone
 * browser, letting go of a held comment could press Delete.
 */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*\/\/.*$/gm, "");
const SHEET = code("src/components/feed/CommentsSheet.tsx");
const NAV = code("src/components/layout/BottomNav.tsx");
const ACTIONS = code("src/components/feed/PostActionsSheet.tsx");
const HELD = code("src/components/feed/HeldCommentMenu.tsx");

describe("a comment that would not post", () => {
  it("says what our own function said, and never what the browser said", () => {
    expect(SHEET).toContain('showToast(rpcErrorText(error?.message, "Couldn\'t post that."));');
    expect(rpcErrorText("TypeError: Failed to fetch", "Couldn't post that.")).toBe("Couldn't post that.");
    expect(rpcErrorText("Load failed", "Couldn't post that.")).toBe("Couldn't post that.");
    // A sentence one of our functions raises still comes through.
    expect(rpcErrorText("Slow down a moment.", "Couldn't post that.")).toBe("Slow down a moment.");
  });
});

describe("unfollowing", () => {
  it("says so, and offers it back", () => {
    const i = ACTIONS.indexOf('supabase.rpc("unfollow_user"');
    expect(i).toBeGreaterThan(-1);
    const after = ACTIONS.slice(i, i + 700);
    expect(after).toContain("Unfollowed @");
    expect(after).toContain('label: "Undo",');
    expect(after).toContain('supabase.rpc("follow_user", { p_target: postUserId })');
  });
});

describe("the tab you are already on", () => {
  it("goes to the top instead of nothing at all", () => {
    expect(NAV).toContain("if (active && atRoot) {");
    expect(NAV).toContain('window.scrollTo({ top: 0, behavior: "smooth" });');
    expect(NAV).toContain('atRoot={pathname === "/home"}');
    expect(NAV).toContain('atRoot={pathname === "/shots"}');
  });
});

describe("the star on a comment", () => {
  it("keeps its 13px glyph and gets a 36px target", () => {
    const i = SHEET.indexOf("data-comment-hype");
    expect(i).toBeGreaterThan(-1);
    const button = SHEET.slice(i, i + 400);
    // 13px glyph, 2.5 of padding each side (10px), inside a row the negative
    // margin keeps the height of.
    expect(button).toContain("-my-2.5");
    expect(button).toContain("py-2.5");
    expect(button).toContain("px-1.5");
    expect(button).toContain("<HypeIcon size={13}");
  });
});

describe("letting go of a held comment", () => {
  it("cannot press anything for a moment, which is how Delete was pressed", () => {
    expect(HELD).toContain("const [armed, setArmed] = useState(false);");
    expect(HELD).toContain("setTimeout(() => setArmed(true), HELD_ARM_MS)");
    expect(HELD).toContain('`fixed inset-0 z-[220] ${armed ? "" : "pointer-events-none"}`');
    // Long enough to outlast the release that opened it.
    expect(HELD_ARM_MS).toBeGreaterThanOrEqual(200);
    expect(HELD_ARM_MS).toBeLessThanOrEqual(400);
  });
});
