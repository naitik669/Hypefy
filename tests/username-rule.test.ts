import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { USERNAME_ONLY_DIGITS, isUsernameAllowed } from "@hypefy/core/username";
import { usernameFromName } from "@hypefy/core/username-seed";
import { checkUsername as webCheck } from "@/app/setup-profile/actions";
import {
  checkUsername,
  saveSetup,
  statusBeforeChecking,
  type SetupClient,
  type SetupForm,
} from "../apps/mobile/src/onboarding/setup";
import { saveProfileEdit } from "../apps/mobile/src/profile/edit";

/**
 * A username may not be only digits, because a phone number is going to be a
 * way to sign in (phone login plan, step 1).
 */

const strip = (p: string) =>
  readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

/** Fails the test if anything is read or written. */
const untouched = { from: () => { throw new Error("asked the database"); } } as unknown as SetupClient;

describe("the rule", () => {
  it("refuses only digits, and nothing else that was allowed", () => {
    for (const bad of ["123", "9876543210", "ab", "has space", "UPPER"]) expect(isUsernameAllowed(bad), bad).toBe(false);
    for (const ok of ["maya", "1maya", "maya99", "98_76", "a.b"]) expect(isUsernameAllowed(ok), ok).toBe(true);
  });

  it("is not suggested from a name that is a number", () => {
    expect(usernameFromName("98765 43210")).toBe("");
    expect(usernameFromName("Maya 99")).toBe("maya99");
  });
});

describe("the phone", () => {
  const form = { displayName: "Maya", username: "9876543210", bio: "", link: "", tags: [], interests: [], pronouns: null, avatarHue: 1, avatarUrl: null, bannerUrl: null } as SetupForm;

  it("refuses it at every step, without asking the database", async () => {
    expect(statusBeforeChecking("9876543210")).toBe("invalid");
    expect(await checkUsername(untouched, "9876543210", "me")).toBe("invalid");
    expect(await saveSetup(untouched, "me", form)).toEqual({ ok: false, error: USERNAME_ONLY_DIGITS });
    expect(await saveProfileEdit(untouched, "me", form as never)).toEqual({ ok: false, error: USERNAME_ONLY_DIGITS });
  });
});

describe("the website", () => {
  it("its check calls it invalid before reading anything", async () => {
    expect(await webCheck("9876543210", "me")).toBe("invalid");
  });

  it("both saves refuse it right after reading the name", () => {
    for (const p of ["src/app/setup-profile/actions.ts", "src/app/(app)/settings/profile/actions.ts"]) {
      expect(strip(p), p).toMatch(
        /const username = input\.username\.trim\(\)\.toLowerCase\(\);\s*if \(isOnlyDigits\(username\)\) return \{ error: USERNAME_ONLY_DIGITS \};/,
      );
    }
  });

  it("both forms judge by the shared rule", () => {
    expect(strip("src/components/settings/EditProfileForm.tsx").match(/isUsernameAllowed\((u|username)\)/g)).toEqual([
      "isUsernameAllowed(u)",
      "isUsernameAllowed(username)",
    ]);
    // Sign-up's two username fields share one hook; tests/signup-steps.test.ts drives it.
    expect(strip("src/lib/useUsernameCheck.ts").match(/isUsernameAllowed\([a-z.]+\)/g)).toEqual([
      "isUsernameAllowed(name)",
      "isUsernameAllowed(initial)",
      "isUsernameAllowed(name)",
    ]);
  });

  it("and so does the phone's sign-up, which has the same hook", () => {
    expect(strip("apps/mobile/src/onboarding/useUsernameCheck.ts").match(/isUsernameAllowed\([a-z.]+\)/g)).toEqual([
      "isUsernameAllowed(name)",
      "isUsernameAllowed(name)",
    ]);
  });

  it("the other fields say why", () => {
    for (const p of [
      "src/components/settings/EditProfileForm.tsx",
      "apps/mobile/app/settings/profile.tsx",
    ]) {
      expect(strip(p), p).toMatch(/\{isOnlyDigits\([a-z.]+\) \? USERNAME_ONLY_DIGITS : "3–20 characters: a–z, 0–9, dot, underscore\."\}/);
    }
  });
});

describe("the database", () => {
  it("0240 refuses the same names and still allows an account without one", () => {
    const sql = readFileSync("supabase/migrations/0240_username_not_only_digits.sql", "utf8").replace(/--.*$/gm, "");
    expect(sql).toMatch(/check \(username is null or username !~ '\^\[0-9\]\+\$'\)/);
  });
});
