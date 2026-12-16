import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/*
 * The phone's profile against the web's ProfileHeader, FollowStats,
 * ProfileAvatar, ProfileBanner and the post grid. Naitik, 14 Dec 2026:
 * "pixel to pixel accuracy". Each value is read beside the web class it
 * copies, so a change on the web fails here too.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function styleBlock(src: string, key: string): string {
  const m = src.match(new RegExp(`\\n\\s*${key}: \\{([^}]*)\\}`));
  return m ? m[1] : "";
}

const HEADER = code("src/components/profile/ProfileHeader.tsx");
const AVATAR = code("src/components/profile/ProfileAvatar.tsx");
const STATS = code("src/components/profile/FollowStats.tsx");
const BANNER = code("src/components/profile/ProfileBanner.tsx");
const GRID = code("src/components/profile/postGrid.ts");
const GRIDS = code("src/components/profile/ProfileGrids.tsx");
const MESSAGE = code("src/components/profile/MessageButton.tsx");
const PHONE = code("apps/mobile/app/u/[username].tsx");

describe("the profile header is the web's", () => {
  it("banner: mx-2, aspect 3/1, rounded-card", () => {
    // data-ph-banner is the desktop profile's hook (PF1); the phone classes are unchanged.
    expect(HEADER).toContain('<div className="relative mx-2 mt-2" data-ph-banner>');
    expect(HEADER).toContain('className="rounded-card"');
    expect(BANNER).toContain("relative aspect-[3/1] overflow-hidden");
    expect(styleBlock(PHONE, "banner")).toMatch(/marginHorizontal: 8, aspectRatio: 3, borderRadius: 16/);
  });

  it("the photo: 84, rounded-[26px], ring-4 outside, -mt-11", () => {
    expect(AVATAR).toMatch(/size = 84,/);
    expect(AVATAR).toContain("rounded-[26px] ring-4 ring-background");
    expect(HEADER).toContain("relative -mt-11 inline-block rounded-[26px]");
    expect(PHONE).toMatch(/const AVATAR = 84;/);
    expect(PHONE).toMatch(/<Avatar name=\{name\} hue=\{view\.hue\} size=\{AVATAR\} src=\{p\.avatar_url\} radius=\{26\} \/>/);
    expect(styleBlock(PHONE, "avatarSlot")).toMatch(/marginTop: -44,/);
    // The ring outside: 4 wider each side, so its corner is 26 + 4.
    expect(styleBlock(PHONE, "avatarRing")).toMatch(/margin: -4,\s*borderRadius: 30,\s*borderWidth: 4/);
  });

  it("stats: flex-1 columns, the count text-xl extrabold, the label xs muted", () => {
    expect(STATS).toContain("text-xl font-extrabold tabular-nums leading-none text-foreground");
    expect(STATS).toContain('<span className="text-xs text-muted">{label}</span>');
    expect(STATS).toContain("flex flex-1 translate-y-2.5 pb-1");
    expect(styleBlock(PHONE, "statN")).toMatch(/fontFamily: family\.extrabold, fontSize: type\.xl/);
    expect(styleBlock(PHONE, "statL")).toMatch(/color: palette\.muted, fontFamily: family\.normal, fontSize: type\.xs/);
    expect(styleBlock(PHONE, "stats")).toMatch(/flex: 1,[^}]*translateY: 10/);
  });

  it("name text-base bold, handle sm muted, tags on surface", () => {
    expect(HEADER).toContain("flex items-center gap-1 text-base font-bold leading-tight");
    expect(PHONE).toMatch(/<DisplayName name=\{name\} profile=\{p\} size=\{type\.base\}/);
    expect(HEADER).toContain("rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium");
    expect(styleBlock(PHONE, "tag")).toMatch(/backgroundColor: palette\.surface/);
  });

  it("someone else's: Follow, Message and the square, each h-10 rounded-xl", () => {
    expect(MESSAGE).toContain("flex h-10 flex-1 items-center justify-center rounded-xl border border-border bg-surface");
    expect(MESSAGE).toContain('supabase.rpc("get_or_create_dm"');
    expect(PHONE).toMatch(/const result = await startChat\(supabase as never, \[view\.profile\.id\], ""\);/);
    expect(PHONE).toMatch(/onPress=\{\(\) => void message\(\)\}/);
    expect(styleBlock(PHONE, "message")).toMatch(/height: 40,[\s\S]*borderRadius: 12,[\s\S]*backgroundColor: palette\.surface/);
    expect(styleBlock(PHONE, "more")).toMatch(/width: 40,\s*height: 40,[\s\S]*borderRadius: 12/);
  });

  it("your own, in its tab, has no bar above the banner", () => {
    expect(PHONE).toMatch(/bar=\{!inTab\}/);
    expect(PHONE).toMatch(/if \(!bar\) return <View style=\{base\.screen\}>\{children\}<\/View>;/);
  });
});

describe("the post grid is the web's", () => {
  it("three square columns, gap-1.5 in px-1.5, rounded-xl tiles on surface", () => {
    expect(GRID).toContain("grid grid-cols-3 gap-1.5");
    expect(GRID).toContain('"px-1.5');
    expect(GRIDS).toContain('className="relative block h-full overflow-hidden rounded-xl bg-surface"');
    expect(styleBlock(PHONE, "gridRow")).toMatch(/gap: 6, paddingHorizontal: 6, marginBottom: 6/);
    expect(styleBlock(PHONE, "cell")).toMatch(/aspectRatio: 1, borderRadius: 12, overflow: "hidden", backgroundColor: palette\.surface/);
    // A third of the row less the gaps, so a short last row keeps its size.
    expect(PHONE).toMatch(/const tileWidth = \(windowWidth - 6 \* 2 - 6 \* 2\) \/ 3;/);
  });

  it("the first photo is the cover, and a gallery says how many", () => {
    expect(GRIDS).toContain("const cover = p.image_urls?.[0] ?? p.image_url ?? null;");
    expect(PHONE).toMatch(/const cover = firstMedia\(tile\.post\);/);
    expect(GRIDS).toContain("{count > 1 && (");
    expect(PHONE).toMatch(/\{count > 1 && <CountBadge n=\{count\} \/>\}/);
  });
});

describe("the tabs are the web's", () => {
  const TABS = code("src/components/profile/PublicProfileTabs.tsx");
  const RE = code("src/components/profile/RehypesGrid.tsx");

  it("Posts, Shots, Rehypes; a lime 2px line under the one you are on", () => {
    expect(TABS).toContain('const tabs: Tab[] = ["Posts", "Shots", "Rehypes"];');
    expect(TABS).toContain("flex flex-1 items-center justify-center gap-1.5 border-b-2 py-3 text-sm font-semibold");
    expect(PHONE).toMatch(/\{PROFILE_TABS\.map\(\(t\) => \{/);
    expect(styleBlock(PHONE, "tabItem")).toMatch(/flex: 1,[\s\S]*paddingVertical: 12,\s*borderBottomWidth: 2/);
    expect(styleBlock(PHONE, "tabItemOn")).toMatch(/borderBottomColor: palette\.accent/);
  });

  it("a Shot tile is 3/4 with the Play mark; a rehype carries its mark and maker", () => {
    expect(GRIDS).toContain('"relative block aspect-[3/4] overflow-hidden rounded-xl bg-surface"');
    expect(styleBlock(PHONE, "shotCell")).toMatch(/aspectRatio: 3 \/ 4/);
    expect(RE).toContain("absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/55 text-accent");
    expect(styleBlock(PHONE, "rehypeMark")).toMatch(/left: 6,\s*top: 6,\s*width: 20,\s*height: 20,\s*borderRadius: 10,\s*backgroundColor: "rgba\(0,0,0,0\.55\)"/);
    expect(RE).toContain("px-1.5 pb-1 pt-4 text-[10px] font-bold text-white");
    expect(styleBlock(PHONE, "madeBy")).toMatch(/paddingHorizontal: 6, paddingBottom: 4, paddingTop: 16/);
  });

  it("each tab's grid is read only when it is opened", () => {
    expect(PHONE).toMatch(/if \(tab === "Shots" && shots === null\) \{\s*loadUserShots\(supabase as never, profileId\)/);
    expect(PHONE).toMatch(/if \(tab === "Rehypes" && rehypes === null\) \{\s*loadUserRehypes\(supabase as never, profileId\)/);
  });
});
