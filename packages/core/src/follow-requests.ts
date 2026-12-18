/**
 * Follow requests, both directions: the row shape and the "when" label,
 * shared by the web's /requests page and the phone's Follow requests screen.
 * Moved from src/app/(app)/requests/page.tsx (toRows) and
 * src/components/profile/RequestsView.tsx (ago).
 */

export type RequestRow = {
  id: string;
  name: string;
  username: string | null;
  hue: number;
  avatarUrl: string | null;
  at: string;
};

/** The profile columns each side of a request is drawn from. */
export const REQUEST_COLS = "id, display_name, username, avatar_hue, avatar_url";

export function toRequestRows(
  data: Record<string, unknown>[] | null,
  key: "requester" | "target",
): RequestRow[] {
  return (data ?? []).flatMap((r) => {
    const raw = r[key] as Record<string, unknown> | Record<string, unknown>[] | null;
    const p = Array.isArray(raw) ? raw[0] : raw;
    if (!p) return [];
    return [
      {
        id: p.id as string,
        name: (p.display_name as string) ?? (p.username as string) ?? "User",
        username: (p.username as string) ?? null,
        hue: (p.avatar_hue as number) ?? 280,
        avatarUrl: (p.avatar_url as string) ?? null,
        at: r.created_at as string,
      },
    ];
  });
}

export function requestAgo(iso: string) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days < 1) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
