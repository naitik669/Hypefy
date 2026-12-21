import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { HIDDEN_FILE, PEOPLE_WORDS, parseHidden, readHidden, showHiddenLabel, writeHidden, type HiddenFs } from "../apps/mobile/src/people/hidden";

/**
 * The People page on the phone (21 Dec 2026): the web's /people. Ranking
 * and reads are core's (people-rank, people-suggestions, tested there); the
 * hidden list is driven; the screen is read.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}
const WEB_PAGE = readFileSync("src/app/(app)/people/page.tsx", "utf8");
const WEB_GRID = readFileSync("src/components/people/PeopleGrid.tsx", "utf8");
const WEB_DISCOVER = readFileSync("src/components/discover/DiscoverView.tsx", "utf8");

function memFs(start: Record<string, string> = {}, fail = false) {
  const store = { ...start };
  const fs: HiddenFs = {
    read: async (n) => {
      if (fail) throw new Error("no");
      return store[n] ?? null;
    },
    write: async (n, t) => {
      if (fail) throw new Error("no");
      store[n] = t;
    },
  };
  return { fs, store };
}

describe("the hidden list", () => {
  it("reads what it wrote", async () => {
    const m = memFs();
    await writeHidden(m.fs, ["a", "b"]);
    expect(m.store[HIDDEN_FILE]).toBe('["a","b"]');
    expect(await readHidden(m.fs)).toEqual(["a", "b"]);
  });

  it("nothing stored, junk, or non-strings is nobody hidden", async () => {
    expect(await readHidden(memFs().fs)).toEqual([]);
    expect(parseHidden("not json")).toEqual([]);
    expect(parseHidden('{"a":1}')).toEqual([]);
    expect(parseHidden('["a",2,null,"b"]')).toEqual(["a", "b"]);
  });

  it("a refusing file system breaks nothing", async () => {
    const m = memFs({}, true);
    await expect(writeHidden(m.fs, ["a"])).resolves.toBeUndefined();
    expect(await readHidden(m.fs)).toEqual([]);
  });

  it("the words are the web's", () => {
    expect(WEB_PAGE).toContain(PEOPLE_WORDS.title);
    expect(WEB_PAGE).toContain(PEOPLE_WORDS.sub);
    expect(WEB_GRID).toContain(PEOPLE_WORDS.emptyTitle.replace("'", "&apos;"));
    expect(WEB_GRID).toContain(PEOPLE_WORDS.emptyText);
    expect(WEB_DISCOVER).toContain(PEOPLE_WORDS.linkSub);
    expect(WEB_DISCOVER).toContain(PEOPLE_WORDS.title);
    expect(showHiddenLabel(1)).toBe("Show the one you hid");
    expect(showHiddenLabel(3)).toBe("Show the 3 you hid");
    expect(WEB_GRID).toContain('Show the {hidden.length === 1 ? "one" : hidden.length} you hid');
  });
});

describe("the screens", () => {
  const page = code("apps/mobile/app/people.tsx");
  const discover = code("apps/mobile/app/(tabs)/discover.tsx");

  it("loads the web's ranking and hides who you hid", () => {
    expect(page).toContain("got = await loadPeopleSuggestions(supabase as never, me);");
    expect(page).toContain("(people ?? []).filter((p) => !hidden.includes(p.id))");
    expect(page).toContain("pagesOf(shown, PAGE_SIZE)");
    expect(page).toMatch(/const PAGE_SIZE = 4;/);
  });

  it("✕ remembers; the empty page offers them back", () => {
    expect(page).toContain("onHide={() => remember([...hidden, p.id])}");
    expect(page).toMatch(/const remember = useCallback\(\(ids: string\[\]\) => \{\s*setHidden\(ids\);\s*void writeHidden\(files, ids\);/);
    expect(page).toMatch(/\{hidden\.length > 0 && \(\s*<Pressable accessibilityRole="button" onPress=\{\(\) => remember\(\[\]\)\}/);
  });

  it("a failed follow is put back", () => {
    expect(page).toMatch(/if \("error" in result\) \{\s*setFollows\(\(s\) => \(\{ \.\.\.s, \[id\]: prev \}\)\);/);
  });

  it("Discover's People chip leads here first, as the web's", () => {
    expect(discover).toMatch(/\{cat === "People" && <PeopleGridLink \/>\}\s*\{cat === "People" &&/);
    expect(discover).toContain('router.push("/people")');
  });
});
