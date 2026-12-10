import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { ownReadPositions } from "@/lib/read-marks";

/**
 * Hide read receipts, enforced by the database (0235, 8 Dec 2026). The rules
 * themselves are proved by supabase/checks/0235_read_receipts; this covers
 * the app reading its OWN position, which after 0235 is no longer
 * last_read_at for someone who hides receipts.
 */

const C = "c1";

describe("ownReadPositions", () => {
  it("takes the true position from my_read_marks, not the masked column", () => {
    const got = ownReadPositions(
      { data: [{ conversation_id: C, read_at: "2026-12-08T10:00:00Z" }], error: null },
      [{ conversation_id: C, last_read_at: null }],
    );
    expect(got.get(C)).toBe("2026-12-08T10:00:00Z");
  });

  it("falls back to last_read_at while 0235 has not been run", () => {
    const got = ownReadPositions(
      { data: null, error: { code: "PGRST202", message: "Could not find the function" } },
      [{ conversation_id: C, last_read_at: "2026-12-08T09:00:00Z" }],
    );
    expect(got.get(C)).toBe("2026-12-08T09:00:00Z");
  });

  it("trusts an error over whatever data came with it", () => {
    const got = ownReadPositions(
      { data: [], error: { message: "permission denied" } },
      [{ conversation_id: C, last_read_at: "2026-12-08T09:00:00Z" }],
    );
    expect(got.get(C)).toBe("2026-12-08T09:00:00Z");
  });

  it("does not mix the two when the function answers", () => {
    const got = ownReadPositions(
      { data: [], error: null },
      [{ conversation_id: C, last_read_at: "2026-12-08T09:00:00Z" }],
    );
    expect(got.has(C)).toBe(false);
  });
});

describe("the app reads its own position through ownReadPositions", () => {
  const strip = (s: string) =>
    s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

  it("the inbox", () => {
    const src = strip(readFileSync("src/app/(app)/messages/load-rows.ts", "utf8"));
    expect(src).toMatch(/\.rpc\("my_read_marks"[^)]*p_conversation_ids: convIds/);
    expect(src).toMatch(/const readByConv = ownReadPositions\(\s*marksRes/);
    expect(src).not.toMatch(/readByConv\.set\(/);
  });

  it("the chat's first-unread line", () => {
    const src = strip(readFileSync("src/components/messages/RealChatView.tsx", "utf8"));
    expect(src).toMatch(/\.rpc\("my_read_marks"[^)]*p_conversation_ids: \[conversationId\]/);
    expect(src).toMatch(/const lastReadAt =\s*ownReadPositions\(\s*marks/);
  });
});
