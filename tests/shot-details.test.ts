import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  DEFAULT_SHOT_SETTINGS,
  hasCustomSettings,
  shotSettingsReady,
  shotSettingsRow,
} from "@/lib/shot-settings";

/**
 * The Shot details page, layout A (4 Dec): cover with Preview and Edit
 * cover, caption beside it, settings card, a grey Post Shot, and More
 * settings (0231) that only appear once the database has their columns.
 */

/** Source without comments or imports, so neither can satisfy a check. */
const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import[\s\S]*?;$/gm, "");

describe("shotSettingsRow: only what was changed goes in the row", () => {
  it("the defaults write nothing, so a Shot posts before 0231 has run", () => {
    expect(shotSettingsRow(DEFAULT_SHOT_SETTINGS)).toEqual({});
    expect(shotSettingsRow(null)).toEqual({});
    expect(shotSettingsRow(undefined)).toEqual({});
    expect(hasCustomSettings(DEFAULT_SHOT_SETTINGS)).toBe(false);
  });

  it("each change writes its own column", () => {
    expect(shotSettingsRow({ ...DEFAULT_SHOT_SETTINGS, hideHypeCount: true })).toEqual({ hide_hype_count: true });
    expect(shotSettingsRow({ ...DEFAULT_SHOT_SETTINGS, hideShareCount: true })).toEqual({ hide_share_count: true });
    expect(shotSettingsRow({ ...DEFAULT_SHOT_SETTINGS, allowRehype: false })).toEqual({ allow_rehype: false });
    expect(hasCustomSettings({ ...DEFAULT_SHOT_SETTINGS, allowRehype: false })).toBe(true);
  });
});

describe("shotSettingsReady: the switches show only when the columns exist", () => {
  const fake = (error: unknown) =>
    ({
      from: () => ({ select: () => ({ limit: async () => ({ data: [], error }) }) }),
    }) as unknown as Parameters<typeof shotSettingsReady>[0];

  it("columns there: ready", async () => {
    expect(await shotSettingsReady(fake(null))).toBe(true);
  });

  it("0231 not run yet (42703): not ready", async () => {
    expect(await shotSettingsReady(fake({ code: "42703", message: "column shots.allow_rehype does not exist" }))).toBe(false);
  });

  it("a client that throws instead of answering: not ready, never an unhandled rejection", async () => {
    const throwing = {
      from: () => ({ select: () => ({}) }),
    } as unknown as Parameters<typeof shotSettingsReady>[0];
    await expect(shotSettingsReady(throwing)).resolves.toBe(false);
  });

  it("any other failure: not ready either, which leaves the old defaults", async () => {
    expect(await shotSettingsReady(fake({ code: "500", message: "down" }))).toBe(false);
  });
});

describe("the uploader writes the settings into both rows", () => {
  const up = code("src/components/upload/UploadProvider.tsx");

  it("a Shot and a scheduled Shot alike", () => {
    expect(up.match(/\.\.\.shotSettingsRow\(a\.settings\),/g) ?? []).toHaveLength(2);
    const shots = up.slice(up.indexOf('supabase.from("shots").insert({'));
    expect(shots.slice(0, shots.indexOf("})"))).toContain("...shotSettingsRow(a.settings),");
  });

  it("and a Shot that has to be retried keeps them", () => {
    expect(up).toContain("settings: a.settings ?? null,");
  });
});

describe("the details page", () => {
  const src = code("src/components/create/ShotPreview.tsx");
  // From the page's named parts: since the desktop studio (U1, 9 Dec) the
  // cover, caption, settings and sheets are built once above both layouts,
  // so the page's text starts there rather than at its root element.
  const shot = src.slice(src.indexOf("const cover = ("));

  it("sends the settings only once the columns exist", () => {
    const call = src.slice(src.indexOf("uploadShot({"));
    expect(call.slice(0, call.indexOf("});"))).toContain("settings: settingsReady ? settings : null,");
    expect(src).toContain("void shotSettingsReady(supabase).then((ok) => {");
  });

  it("shows More settings only when ready", () => {
    const at = shot.indexOf("data-more-settings");
    expect(at).toBeGreaterThan(-1);
    expect(shot.slice(shot.lastIndexOf("{settingsReady && (", at), at)).toContain("onClick={() => setMoreOpen(true)}");
  });

  it("More settings holds the three switches, each flipping its own setting", () => {
    expect(shot).toContain("onToggle={() => setSettings((s) => ({ ...s, hideHypeCount: !s.hideHypeCount }))}");
    expect(shot).toContain("onToggle={() => setSettings((s) => ({ ...s, hideShareCount: !s.hideShareCount }))}");
    expect(shot).toContain("onToggle={() => setSettings((s) => ({ ...s, allowRehype: !s.allowRehype }))}");
  });

  it("the cover has Preview and Edit cover", () => {
    const cover = shot.slice(shot.indexOf("data-cover"), shot.indexOf("Edit cover"));
    // Opens with the sound on since 8 Dec, so the click does two things.
    expect(cover).toMatch(/onClick=\{\(\) => \{\s*setPreviewMuted\(false\);\s*setPreviewing\(true\);/);
    expect(cover).toContain("onClick={onEditCover}");
  });

  it("Edit cover goes back to the editor with Cover open", () => {
    const screen = code("src/components/create/CreateScreen.tsx");
    const preview = screen.slice(screen.indexOf("<ShotPreview"));
    const props = preview.slice(0, preview.indexOf("/>"));
    expect(props).toContain('setEditorTool("cover");');
    expect(props).toContain("setCaptioning(false);");
    const editor = screen.slice(screen.indexOf("<ShotEditor"));
    expect(editor.slice(0, editor.indexOf("/>"))).toContain("openTool={editorTool}");
    expect(code("src/components/create/ShotEditor.tsx")).toContain("const [tool, setTool] = useState<Tool>(openTool);");
  });

  it("Post Shot is grey, with no arrow", () => {
    const at = shot.indexOf("data-post-shot");
    const btn = shot.slice(shot.lastIndexOf("<button", at), shot.indexOf("</button>", at));
    expect(btn).toContain("bg-white/[0.14]");
    expect(btn).not.toContain("bg-accent");
    expect(btn).not.toMatch(/Icon|<svg/);
  });
});

describe("0231", () => {
  const sql = readFileSync("supabase/migrations/0231_shot_more_settings.sql", "utf8").replace(/--.*$/gm, "");

  it("lets authenticated write the three columns", () => {
    expect(sql).toMatch(/grant insert \(hide_hype_count, hide_share_count, allow_rehype\) on public\.shots to authenticated;/);
  });

  it("turning rehypes off is enforced by the rehype policy, not the button", () => {
    const policy = sql.slice(sql.indexOf("create policy shot_reposts_insert_own"), sql.indexOf("create or replace function"));
    expect(policy).toContain("and s.allow_rehype");
    expect(policy).toContain("(select auth.uid()) = user_id");
  });

  it("a scheduled Shot carries its settings when published", () => {
    const fn = sql.slice(sql.indexOf("create or replace function public.publish_due_scheduled_shots()"));
    expect(fn.match(/hide_hype_count, hide_share_count, allow_rehype/g) ?? []).toHaveLength(3);
  });
});
