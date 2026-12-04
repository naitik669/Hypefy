import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

/**
 * Every column the Shot insert writes must be one `authenticated` may insert.
 *
 * 0150 replaced the table-wide INSERT on shots with a column list. 0210 then
 * added `audience` believing "shots grants at table level, so there is no
 * column grant to add" — which 0150 had already made untrue — and the
 * uploader began sending `audience` on every Shot. Postgres refuses the whole
 * row when one column is not granted ("permission denied for table shots",
 * a 403), so every Shot posted from 20 Nov failed after its video had
 * uploaded. The live database had no Shot newer than 14 Nov.
 */

/** Source without comments or imports, so neither can satisfy a check. */
const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import[\s\S]*?;$/gm, "");

/** The columns `authenticated` may insert on shots, replaying the migrations in order. */
function grantedShotInsert(upTo?: string): Set<string> {
  const files = readdirSync("supabase/migrations")
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .filter((f) => !upTo || f <= upTo);
  let granted = new Set<string>();
  for (const f of files) {
    const sql = readFileSync(`supabase/migrations/${f}`, "utf8").replace(/--.*$/gm, "");
    const re = /(revoke\s+insert\s+on\s+(?:table\s+)?public\.shots\s+from[^;]*authenticated)|grant\s+insert\s*\(([^)]*)\)\s*on\s+(?:table\s+)?public\.shots\s+to[^;]*authenticated/gi;
    for (const m of sql.matchAll(re)) {
      if (m[1]) granted = new Set();
      else for (const c of m[2].split(",")) granted.add(c.trim());
    }
  }
  return granted;
}

/** The keys the Shot insert names directly (spread helpers are checked by driving them). */
function shotInsertKeys(): string[] {
  const up = code("src/components/upload/UploadProvider.tsx");
  const at = up.indexOf('supabase.from("shots").insert({');
  expect(at).toBeGreaterThan(-1);
  const body = up.slice(at, up.indexOf("})", at));
  return [...body.matchAll(/^\s*(\w+):/gm)].map((m) => m[1]);
}

describe("the Shot insert only writes columns it is allowed to", () => {
  it("names no column outside the grant that is live (0150 + 0228)", () => {
    // 0228 is the newest migration applied on live that grants shots columns.
    const live = grantedShotInsert("0228_shot_layers_filter_sound.sql");
    const keys = shotInsertKeys();
    expect(keys.length).toBeGreaterThan(5);
    expect(keys.filter((k) => !live.has(k))).toEqual([]);
  });
});

describe("the audience goes in only when it is not the default", () => {
  it("everyone is left to the column default; Hype buddies is written", async () => {
    const { shotAudienceRow } = await import("@/lib/shot-audience-row");
    expect(shotAudienceRow("everyone")).toEqual({});
    expect(shotAudienceRow(undefined)).toEqual({});
    expect(shotAudienceRow("hypers")).toEqual({ audience: "hypers" });
  });

  it("the Shot insert takes its audience from that, not directly", () => {
    const up = code("src/components/upload/UploadProvider.tsx");
    const at = up.indexOf('supabase.from("shots").insert({');
    const body = up.slice(at, up.indexOf("})", at));
    expect(body).toContain("...shotAudienceRow(a.audience),");
  });

  it("and 0230 grants the column, so a Hype-buddies Shot can post once it is applied", () => {
    expect(grantedShotInsert("0229_zzz").has("audience")).toBe(false);
    expect(grantedShotInsert().has("audience")).toBe(true);
  });
});
