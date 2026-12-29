import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Vanish mode and Screenshot alerts are settings nothing acts on: the
 * database keeps the switch and no code deletes a seen message or notices a
 * screenshot. Both clients offered them until 29 Dec 2026. They may only be
 * drawn while already on, so a chat that has one can turn it off.
 */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\s+/g, " ");

const rowsOf = (src: string) => src.split(/(?=<PrivacyRow )/).slice(1);

describe.each([
  ["the website", "src/components/messages/ConversationInfo.tsx", "vanish", "shot"],
  ["the phone", "apps/mobile/app/chat-info/[id].tsx", "chat.vanishMode", "chat.screenshotAlert"],
])("%s", (_, path, vanish, shot) => {
  const src = code(path);

  it.each([
    ["Vanish mode", vanish],
    ["Screenshot alerts", shot],
  ])("offers %s only while it is on", (label, on) => {
    const rows = rowsOf(src).filter((r) => r.includes(`label="${label}"`));
    expect(rows).toHaveLength(1);
    const before = src.slice(0, src.indexOf(rows[0])).trimEnd();
    expect(before.endsWith(`{${on} && (`)).toBe(true);
    expect(rows[0]).toContain(`on={${on}}`);
    // And says so there, rather than repeating the promise.
    expect(rows[0]).toContain('sub="Not working yet. Tap to turn off"');
  });

  it("still always offers Disappearing messages", () => {
    const row = rowsOf(src).find((r) => r.includes('label="Disappearing messages"'))!;
    expect(src.slice(0, src.indexOf(row)).trimEnd().endsWith("&& (")).toBe(false);
  });
});
