/**
 * Your own read position in each chat (0235).
 *
 * Since 0235, conversation_members.last_read_at is what OTHER members may
 * see: null while its owner hides read receipts. Your true position is
 * read_at, which only my_read_marks returns. Reading your own last_read_at
 * would make every chat look unread to someone who hides receipts.
 *
 * Until 0235 is run, my_read_marks does not exist and last_read_at is still
 * the true position, so the answer falls back to it. That keeps this app
 * right on both sides of a migration that is run by hand.
 */
export type ReadMarksResult = {
  data: Array<{ conversation_id: string; read_at: string | null }> | null;
  error: unknown;
};

export function ownReadPositions(
  marks: ReadMarksResult,
  ownRows: Array<{ conversation_id: string; last_read_at?: string | null }>,
): Map<string, string | null> {
  const out = new Map<string, string | null>();
  if (marks.error || !marks.data) {
    for (const r of ownRows) out.set(r.conversation_id, r.last_read_at ?? null);
    return out;
  }
  for (const m of marks.data) out.set(m.conversation_id, m.read_at);
  return out;
}
