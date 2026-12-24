import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/** "Add account" on the phone lists the accounts already there, as the web's AccountGate. */
const strip = (p: string) => readFileSync(p, "utf8").replace(/\{?\/\*[\s\S]*?\*\/\}?/g, "").replace(/^\s*\/\/.*$/gm, "").replace(/^import .*$/gm, "");
const SCREEN = strip("apps/mobile/src/auth/AddAccount.tsx");

describe("Add account", () => {
  it("is what ?add=1 opens; plain sign-in stays the form", () => {
    expect(strip("apps/mobile/app/signin.tsx")).toMatch(/add === "1" \? <AddAccount \/> : <AuthCard mode="signin" \/>/);
  });

  it("says what the web's says", () => {
    const web = readFileSync("src/components/auth/AccountGate.tsx", "utf8");
    for (const words of ["Switch account", "Pick an account or add a new one.", "Add another account", "Done"]) {
      expect(web).toContain(words);
      expect(SCREEN).toContain(words);
    }
  });

  it("starts afresh after a switch, and reads the list again when one could not be done", () => {
    expect(SCREEN).toMatch(/if \(done === "ok"\) \{\s*router\.replace\("\/"\);\s*return;\s*\}\s*setAccounts\(await readSaved\(secureSessionStore\)\);/);
  });

  it("the form goes back to the list", () => {
    expect(SCREEN).toMatch(/<AuthCard mode="signin" onExit=\{backToList\} \/>/);
    expect(strip("apps/mobile/src/auth/AuthCard.tsx")).toMatch(/onExit \? onExit\(\) : router\.canGoBack\(\)/);
  });
});
