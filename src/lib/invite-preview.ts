import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { normaliseInviteCode } from "@/lib/invite-link";

/** Whose invite a code is, as /i/<code> and its link preview show it (0236). */
export type InvitePreview = {
  code: string;
  open: boolean;
  kind: "member" | "waitlist";
  name: string | null;
  username: string | null;
  avatarUrl: string | null;
  hue: number;
  left: number;
  max: number;
};

/**
 * One read per request, shared by the page, its metadata and nothing else.
 * Null for a code of the wrong shape (never sent to the database), one that
 * does not exist, or when the read fails: every caller treats those alike,
 * as "this invite doesn't work", and a failure is logged.
 */
export const invitePreview = cache(async (raw: string): Promise<InvitePreview | null> => {
  const code = normaliseInviteCode(decodeURIComponent(raw));
  if (!code) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("invite_preview" as never, { p_code: code } as never);
  if (error) {
    console.error(`[invite] preview failed: ${(error as { message?: string }).message ?? "unknown"}`);
    // Before 0236 runs there is no invite_preview, but 0234's links still
    // open: say so without a name rather than calling them used up.
    const { data: open, error: openError } = await supabase.rpc("invite_is_open" as never, { p_code: code } as never);
    return openError ? null : unnamedPreview(code, open === true);
  }
  return toPreview(data);
});

/** The RPC's first row in the app's own shape. Exported for the tests. */
export function toPreview(data: unknown): InvitePreview | null {
  const row = Array.isArray(data) ? data[0] : null;
  if (!row || typeof row.code !== "string") return null;
  const max = Number(row.max_uses) || 0;
  return {
    code: row.code,
    open: row.open === true,
    kind: row.kind === "waitlist" ? "waitlist" : "member",
    name: row.display_name ?? row.username ?? null,
    username: row.username ?? null,
    avatarUrl: row.avatar_url ?? null,
    hue: typeof row.avatar_hue === "number" ? row.avatar_hue : 200,
    left: Math.max(0, max - (Number(row.uses) || 0)),
    max,
  };
}

/** An invite known only to be open or not: no sender, no count. */
export function unnamedPreview(code: string, open: boolean): InvitePreview {
  return { code, open, kind: "member", name: null, username: null, avatarUrl: null, hue: 200, left: 1, max: 1 };
}

/** The headline, the same in the page, its title and the preview picture. */
export function inviteHeadline(p: InvitePreview | null): string {
  if (!p) return "Hypefy is invite only";
  if (p.kind === "waitlist") return "You're off the waitlist";
  const first = p.name?.trim().split(/\s+/)[0] || "A friend";
  return `${first} saved you a spot on Hypefy`;
}
