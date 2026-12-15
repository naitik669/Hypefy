import type { SearchProfile, SearchPost, SearchResults, SearchShot } from "./load";

/**
 * The flat list a search screen renders.
 *
 * One list rather than several, so the whole thing scrolls as one. Headings
 * are rows too, and the two grids are cut into rows of three, so the list
 * still only draws what is on screen.
 *
 * In its own module, with no react-native import, so a Node test can CALL
 * it — the same reason `dob-parts`, `entry` and `css-color` are separate.
 * A screen file cannot be imported in a test at all, so logic left there
 * can only be checked by reading source.
 */
export type SearchTab = "Top" | "People" | "Posts" | "Shots" | "Tags";

/** The web's FilterPills, in the web's order. */
export const SEARCH_TABS: readonly SearchTab[] = ["Top", "People", "Posts", "Shots", "Tags"];

/** Three across, as the web's ShotResultsGrid and PostResultsGrid. */
export const GRID_COLUMNS = 3;

export type SearchRow =
  | { key: string; kind: "heading"; label: string }
  | { key: string; kind: "tag"; tag: { tag: string; count: number } }
  | { key: string; kind: "person"; person: SearchProfile }
  | { key: string; kind: "shots"; shots: SearchShot[] }
  | { key: string; kind: "posts"; posts: SearchPost[] };

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * The web's results order — Tags, People, Shots, Posts — each shown on Top
 * and on its own pill only.
 */
export function buildSections(results: SearchResults, tab: SearchTab = "Top"): SearchRow[] {
  const show = (t: SearchTab) => tab === "Top" || tab === t;
  const out: SearchRow[] = [];
  /*
   * A heading only when its section has something in it: a "People"
   * heading over nothing reads as a section that failed to load, which is
   * the same confusion the failed-versus-empty distinction exists to
   * avoid.
   */
  if (show("Tags") && results.tags.length > 0) {
    out.push({ key: "h-tags", kind: "heading", label: "Tags" });
    // Prefixed, because rows of different tables share no id space and an
    // id shared by chance would make React reconcile the wrong row.
    for (const tag of results.tags) out.push({ key: `t-${tag.tag}`, kind: "tag", tag });
  }
  if (show("People") && results.people.length > 0) {
    out.push({ key: "h-people", kind: "heading", label: "People" });
    for (const person of results.people) out.push({ key: `p-${person.id}`, kind: "person", person });
  }
  if (show("Shots") && results.shots.length > 0) {
    out.push({ key: "h-shots", kind: "heading", label: "Shots" });
    for (const shots of chunk(results.shots, GRID_COLUMNS)) {
      out.push({ key: `s-${shots[0].id}`, kind: "shots", shots });
    }
  }
  if (show("Posts") && results.posts.length > 0) {
    out.push({ key: "h-posts", kind: "heading", label: "Posts" });
    for (const posts of chunk(results.posts, GRID_COLUMNS)) {
      out.push({ key: `o-${posts[0].id}`, kind: "posts", posts });
    }
  }
  return out;
}

/** Everything found, counted the web's way: the "did you mean" line shows under 3. */
export function resultCount(results: SearchResults): number {
  return results.people.length + results.posts.length + results.shots.length + results.tags.length;
}

/** The term a suggestion runs: a tag suggestion is searched as #tag, as on the web. */
export function suggestionTerm(s: { term: string; kind: string }): string {
  return s.kind === "tag" ? `#${s.term}` : s.term;
}
