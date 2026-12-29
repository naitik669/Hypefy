import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { AHEAD_OF_BUILD } from "./helpers/ahead-of-build";

/**
 * Native parts added after 1.3.0 are never imported at the top of a file.
 *
 * The app's JavaScript is sent to phones over the air, including phones whose
 * installed app was built without these. There, the import itself throws, and
 * the app does not open. So each is reached only through `await import(...)`,
 * after its native half has been asked for by name.
 */
const files: string[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const path = `${dir}/${name}`;
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.tsx?$/.test(name)) files.push(path);
  }
};
["apps/mobile/src", "apps/mobile/app", "packages/core/src"].forEach(walk);
const code = (p: string) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");

/** Every way to load it up front. A type-only import leaves nothing behind. */
function eager(src: string, lib: string): boolean {
  const from = new RegExp(`^\\s*(?:import|export)\\s+(?!type\\b)[^;]*?["']${lib}(?:/[^"']*)?["']`, "m");
  return from.test(src) || new RegExp(`\\brequire\\(\\s*["']${lib}`).test(src);
}

describe("native parts newer than the app on people's phones", () => {
  it("the check sees an import when there is one", () => {
    expect(eager('import { a } from "expo-iap";', "expo-iap")).toBe(true);
    expect(eager('import "expo-iap";', "expo-iap")).toBe(true);
    expect(eager('import {\n  a,\n  type B,\n} from "expo-iap/x";', "expo-iap")).toBe(true);
    expect(eager('export * from "expo-iap";', "expo-iap")).toBe(true);
    expect(eager('const a = require("expo-iap");', "expo-iap")).toBe(true);
    expect(eager('import type { A } from "expo-iap";', "expo-iap")).toBe(false);
    expect(eager('const a = await import("expo-iap");', "expo-iap")).toBe(false);
  });

  it.each(AHEAD_OF_BUILD)("%s is only ever loaded late, behind a check that it is there", (lib) => {
    const users = files.filter((p) => new RegExp(`["']${lib}`).test(code(p)));
    expect(users.length, "nothing uses it").toBeGreaterThan(0);
    for (const p of users) {
      const src = code(p);
      expect(eager(src, lib), `${p} would stop older apps opening`).toBe(false);
      const late = src.indexOf(`await import("${lib}")`);
      if (late < 0) continue;
      const asked = src.search(/if \(!(?:requireOptionalNativeModule|TurboModuleRegistry\.get)\(/);
      expect(asked, `${p} loads it without asking whether it is there`).toBeGreaterThan(-1);
      expect(asked).toBeLessThan(late);
    }
  });
});
