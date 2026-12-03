import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dmStartErrorText, rpcErrorText } from "@hypefy/core/rpc-error-text";

const FALLBACK = "Couldn't do that. Try again.";

describe("rpcErrorText", () => {
  it.each([
    "Incorrect PIN",
    "PIN must be 4-6 digits",
    "Unlock your chats, or confirm your password, to change this PIN",
    "Not a member",
  ])("shows our own sentence %j", (m) => {
    expect(rpcErrorText(m, FALLBACK)).toBe(m);
  });

  it.each([
    "TypeError: Failed to fetch",
    "dm_restricted",
    "blocked",
    'permission denied for function schedule_message',
    'new row violates row-level security policy for table "messages"',
    "JWT expired",
    "FetchError: network request failed",
    "",
    null,
    undefined,
    "A".repeat(141),
  ])("hides machine text %j behind the fallback", (m) => {
    expect(rpcErrorText(m as string | null | undefined, FALLBACK)).toBe(FALLBACK);
  });
});

describe("dmStartErrorText", () => {
  it("names the two refusals get_or_create_dm raises", () => {
    expect(dmStartErrorText("dm_restricted")).toBe("They only take DMs from people they follow.");
    expect(dmStartErrorText("blocked")).toBe("You can't message this account.");
  });
  it("falls back for anything else", () => {
    expect(dmStartErrorText("TypeError: Failed to fetch")).toBe("Couldn't open that chat.");
    expect(dmStartErrorText(undefined)).toBe("Couldn't open that chat.");
  });
});

/*
 * The four places that toasted a raw message. Comments are stripped so a
 * mention in prose cannot satisfy or trip the check.
 */
describe("no raw database message reaches a toast on these screens", () => {
  const strip = (s: string) =>
    s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  it.each([
    "src/app/(app)/messages/new/page.tsx",
    "src/components/messages/ScheduleSendSheet.tsx",
    "src/components/settings/AppLockSettings.tsx",
  ])("%s", (file) => {
    const code = strip(readFileSync(file, "utf8"));
    expect(code).not.toMatch(/toast\(\s*error\??\.message\b/);
    expect(code).not.toMatch(/toast\(\s*error\?\.message\s*\?\?/);
    expect(code).toMatch(/(rpcErrorText|dmStartErrorText)\(/);
  });
});
