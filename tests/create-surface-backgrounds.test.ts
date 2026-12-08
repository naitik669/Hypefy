import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

/**
 * The full-screen create surfaces are drawn inside the app shell, over the
 * bottom nav. They hide it only by painting an opaque background on top of it.
 *
 * The Shot details page (PR 177) was given `bg-bg`. There is no `bg` colour
 * token, so Tailwind generated nothing, the page was transparent, and the
 * bottom nav showed through under Post Shot (reported on a phone, 8 Dec).
 * Every background these surfaces use must be a colour that exists.
 */

const css = readFileSync("src/app/globals.css", "utf8");
const dir = "src/components/create";

/** Background classes on every `fixed inset-0 z-[2xx]` surface, comments removed. */
function surfaceBackgrounds(): { file: string; cls: string }[] {
  const out: { file: string; cls: string }[] = [];
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".tsx"))) {
    const src = readFileSync(`${dir}/${f}`, "utf8")
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    for (const m of src.matchAll(/className="(fixed inset-0 z-\[2\d\d\][^"]*)"/g)) {
      for (const c of m[1].split(/\s+/)) {
        if (/^bg-/.test(c)) out.push({ file: f, cls: c });
      }
    }
  }
  return out;
}

/** Whether a bg-* class names a colour Tailwind will actually generate. */
function exists(cls: string): boolean {
  const name = cls.slice(3).split("/")[0];
  if (["black", "white", "transparent"].includes(name)) return true;
  if (/^\[.+\]$/.test(name)) return true;
  return new RegExp(`--color-${name.replace(/[-]/g, "\\-")}\\s*:`).test(css);
}

describe("full-screen create surfaces cover the bottom nav", () => {
  const found = surfaceBackgrounds();

  it("finds the surfaces, the details page among them", () => {
    expect(found.length).toBeGreaterThanOrEqual(5);
    const details = readFileSync(`${dir}/ShotPreview.tsx`, "utf8").match(/className="([^"]*)" data-shot-details/);
    expect(details?.[1]).toMatch(/^fixed inset-0 z-\[200\] /);
  });

  it("every background they use is a colour that exists", () => {
    expect(found.filter((b) => !exists(b.cls))).toEqual([]);
  });

  it("the checker itself rejects a token that is not defined", () => {
    expect(exists("bg-bg")).toBe(false);
    expect(exists("bg-background")).toBe(true);
    expect(exists("bg-black/60")).toBe(true);
  });
});
