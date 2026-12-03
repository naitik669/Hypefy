/**
 * Move one picture in a post to another place in it.
 *
 * Posts could not be reordered before the photos-first composer: the order
 * you picked them in was the post. Returns a new list and leaves the one it
 * was given alone, because it runs inside a state update. An index outside
 * the list changes nothing rather than inventing a hole.
 */
export function moveSlot<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return [...list];
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}
