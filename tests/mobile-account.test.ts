// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  canSavePassword,
  changeEmail,
  downloadData,
  readHasPassword,
  savePassword,
  type AccountAuth,
  type AccountDb,
} from "../apps/mobile/src/settings/account";
import type { ProofSide } from "@hypefy/core/session-proofs";
import type { ExportDb } from "@hypefy/core/account-export";

/**
 * Settings → Account on the phone: email, password and the data download.
 * Everything that decides is driven; only the screens' wiring is read, with
 * comments and imports stripped.
 */

const LIVE = `h.${Buffer.from(JSON.stringify({ session_id: "here" })).toString("base64url")}.s`;

function setUp(over: { totp?: boolean; emailStep?: boolean; whoFails?: boolean; factorsFail?: boolean; wrongPassword?: boolean; refuse?: string; refuseCode?: string; alertFails?: boolean } = {}) {
  const calls: string[] = [];
  const auth: AccountAuth = {
    getUser: async () => ({
      data: {
        user: { id: "me", email: "old@x.com", identities: [{ provider: "email" }], app_metadata: { email_step: over.emailStep } },
      },
      error: over.whoFails ? { message: "timeout" } : null,
    }),
    updateUser: async (change) => {
      calls.push(`update ${JSON.stringify(change)}`);
      return { error: over.refuse ? { message: over.refuse, code: over.refuseCode } : null };
    },
    getSession: async () => ({ data: { session: { access_token: LIVE } } }),
    mfa: {
      listFactors: async () =>
        over.factorsFail
          ? { data: null, error: { message: "timeout" } }
          : {
              data: { all: [{ factor_type: "totp", status: over.totp ? "verified" : "unverified" }] },
              error: null,
            },
    },
  };
  const side = {
    auth: {
      signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
        calls.push(`signin ${email} ${password}`);
        return { error: over.wrongPassword ? { message: "Invalid login credentials" } : null };
      },
    },
    rpc: async (fn: string, args: unknown) => (calls.push(`side ${fn} ${JSON.stringify(args)}`), { data: null, error: null }),
  } as unknown as ProofSide;
  const db: AccountDb = {
    rpc: async (fn, args) => {
      calls.push(`${fn} ${JSON.stringify(args)}`);
      if (over.alertFails) throw new Error("offline");
      return { data: null };
    },
  };
  const yes = vi.fn(async () => {
    calls.push("confirmed");
    return true;
  });
  const no = vi.fn(async () => false);
  return { auth, db, side, calls, yes, no };
}

describe("changing the email", () => {
  it("confirms who is asking BEFORE it asks for the change", async () => {
    const t = setUp();
    const said = await changeEmail(t.auth, t.yes, " new@x.com ", "old@x.com");
    expect(t.calls).toEqual(["confirmed", 'update {"email":"new@x.com"}']);
    expect(said).toEqual({ ok: true, text: "Check both inboxes, confirm the change from the links we sent." });
  });

  it("backing out changes nothing and says nothing", async () => {
    const t = setUp();
    expect(await changeEmail(t.auth, t.no, "new@x.com", "old@x.com")).toBeNull();
    expect(t.calls).toEqual([]);
  });

  it.each(["", "  ", "old@x.com", " old@x.com "])("%j is not a change, and asks nobody anything", async (next) => {
    const t = setUp();
    expect(await changeEmail(t.auth, t.yes, next, "old@x.com")).toBeNull();
    expect(t.yes).not.toHaveBeenCalled();
  });

  it("a refusal is shown", async () => {
    const t = setUp({ refuse: "Email address already in use" });
    expect(await changeEmail(t.auth, t.yes, "new@x.com", "old@x.com")).toEqual({
      ok: false,
      text: "Email address already in use",
    });
  });
});

describe("changing the password", () => {
  const input = { hasPassword: true, current: "oldpass1", next: "newpass12", email: "old@x.com" };

  it("checks the current password first, then changes it, then writes the alert", async () => {
    const t = setUp();
    const said = await savePassword(t.auth, t.db, t.yes, t.side, input);
    expect(t.calls).toEqual([
      "signin old@x.com oldpass1",
      'side confirm_session {"p_session":"here"}',
      'update {"password":"newpass12"}',
      'log_security_alert {"p_body":"Your password was changed"}',
    ]);
    expect(said).toEqual({ ok: true, text: "Password updated." });
  });

  it("a wrong current password changes nothing", async () => {
    const t = setUp({ wrongPassword: true });
    expect(await savePassword(t.auth, t.db, t.yes, t.side, input)).toEqual({ ok: false, text: "Current password is incorrect." });
    expect(t.calls).toEqual(["signin old@x.com oldpass1"]);
  });

  it("with two-factor on it asks for the authenticator and never signs in again", async () => {
    const t = setUp({ totp: true });
    expect((await savePassword(t.auth, t.db, t.yes, t.side, input))?.ok).toBe(true);
    expect(t.calls.slice(0, 2)).toEqual(["confirmed", 'update {"password":"newpass12"}']);
  });

  it("with email codes on it confirms by code, since a password sign-in would owe one", async () => {
    const t = setUp({ emailStep: true });
    expect((await savePassword(t.auth, t.db, t.yes, t.side, input))?.ok).toBe(true);
    expect(t.calls.slice(0, 2)).toEqual(["confirmed", 'update {"password":"newpass12"}']);
    const unread = setUp({ whoFails: true });
    expect((await savePassword(unread.auth, unread.db, unread.yes, unread.side, input))?.ok).toBe(false);
    expect(unread.calls).toEqual([]);
  });

  it("with two-factor on, backing out changes nothing", async () => {
    const t = setUp({ totp: true });
    expect(await savePassword(t.auth, t.db, t.no, t.side, input)).toBeNull();
    expect(t.calls).toEqual([]);
  });

  it("a factor list that could not be read stops, rather than being taken as no factor", async () => {
    const t = setUp({ factorsFail: true });
    expect((await savePassword(t.auth, t.db, t.yes, t.side, input))?.ok).toBe(false);
    expect(t.calls).toEqual([]);
  });

  it("a Google account sets its first password after confirming", async () => {
    const t = setUp();
    const said = await savePassword(t.auth, t.db, t.yes, t.side, { ...input, hasPassword: false, current: "" });
    expect(t.calls).toEqual([
      "confirmed",
      'update {"password":"newpass12"}',
      'log_security_alert {"p_body":"A password was added to your account"}',
    ]);
    expect(said?.text).toMatch(/^Password set\./);
  });

  it("a Google account backing out sets nothing", async () => {
    const t = setUp();
    expect(await savePassword(t.auth, t.db, t.no, t.side, { ...input, hasPassword: false, current: "" })).toBeNull();
    expect(t.calls).toEqual([]);
  });

  it("a refused change is not reported as done, and writes no alert", async () => {
    const t = setUp({ refuse: "New password should be different" });
    expect(await savePassword(t.auth, t.db, t.yes, t.side, input)).toEqual({ ok: false, text: "New password should be different" });
    expect(t.calls.join()).not.toContain("log_security_alert");
  });

  it("where only a fresh sign-in may change it, it says what to do", async () => {
    const t = setUp({ refuse: "Password update requires reauthentication", refuseCode: "reauthentication_needed" });
    expect((await savePassword(t.auth, t.db, t.yes, t.side, input))?.text).toMatch(/Sign out, sign in again/);
  });

  it("an alert that could not be written does not deny a change that happened", async () => {
    const t = setUp({ alertFails: true });
    expect((await savePassword(t.auth, t.db, t.yes, t.side, input))?.ok).toBe(true);
  });

  it("needs eight characters, and the current password unless there is none", () => {
    expect(canSavePassword(true, "x", "1234567")).toBe(false);
    expect(canSavePassword(true, "x", "12345678")).toBe(true);
    expect(canSavePassword(true, "", "12345678")).toBe(false);
    expect(canSavePassword(null, "", "12345678")).toBe(false);
    expect(canSavePassword(false, "", "12345678")).toBe(true);
  });

  it("whether there is a password comes from the identities; unreadable is unknown, not none", async () => {
    const t = setUp();
    expect(await readHasPassword(t.auth)).toBe(true);
    const google = { ...t.auth, getUser: async () => ({ data: { user: { id: "me", identities: [{ provider: "google" }] } } }) };
    expect(await readHasPassword(google)).toBe(false);
    const down = { ...t.auth, getUser: async () => Promise.reject(new Error("offline")) };
    expect(await readHasPassword(down)).toBeNull();
  });
});

describe("the data download", () => {
  function exportDb(fail = false): ExportDb {
    const q: Record<string, unknown> = {};
    q.eq = q.order = () => q;
    q.range = async () => (fail ? { data: null, error: { message: "timeout" } } : { data: [], error: null });
    q.maybeSingle = async () => ({ data: { id: "me", username: "maya" }, error: null });
    return { from: () => ({ select: () => q }), rpc: async () => ({ data: null, error: null }) } as unknown as ExportDb;
  }
  const now = new Date("2026-12-23T12:00:00Z");

  it("saves the person's data under a dated name", async () => {
    const save = vi.fn(async (_name: string, _contents: string) => true);
    expect(await downloadData(setUp().auth, exportDb(), save, now)).toBe("saved");
    const [name, contents] = save.mock.calls[0];
    expect(name).toBe("hypefy-export-2026-12-23.json");
    expect(JSON.parse(contents)).toMatchObject({ account: { id: "me" }, profile: { username: "maya" } });
  });

  it("a read that failed saves nothing", async () => {
    const save = vi.fn(async () => true);
    expect(await downloadData(setUp().auth, exportDb(true), save, now)).toBe("failed");
    expect(save).not.toHaveBeenCalled();
  });

  it("backing out of the picker is not a failure, and a write that fails is", async () => {
    expect(await downloadData(setUp().auth, exportDb(), async () => false, now)).toBe("cancelled");
    expect(await downloadData(setUp().auth, exportDb(), async () => Promise.reject(new Error("full")), now)).toBe("failed");
  });
});

describe("the screens", () => {
  const code = (path: string) =>
    readFileSync(path, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1")
      .replace(/^import[\s\S]*?from "[^"]+";$/gm, "");

  it("Account stacks the forms, the download, sign-out and deletion, as the web does", () => {
    const at = (src: string, tag: string) => {
      const i = src.lastIndexOf(tag);
      expect(i, tag).toBeGreaterThan(-1);
      return i;
    };
    const phone = code("apps/mobile/app/settings/account.tsx");
    const web = code("src/app/(app)/settings/account/page.tsx");
    for (const [src, out] of [[phone, "<SignOutRow"], [web, "<SignOutButton"]]) {
      const order = ["<AccountForms", "<DataExport", out, "<DeleteAccount"].map((t) => at(src, t));
      expect(order).toEqual([...order].sort((a, b) => a - b));
    }
  });

  it("the words are the website's", () => {
    const flat = (s: string) => s.replace(/\s+/g, " ");
    const web = flat(code("src/components/settings/AccountForms.tsx") + code("src/components/settings/DataExport.tsx"));
    const phone = flat(
      ["AccountForms.tsx", "DataExport.tsx", "account.ts"].map((f) => code(`apps/mobile/src/settings/${f}`)).join(" "),
    );
    for (const words of [
      "New email address",
      "Change email",
      "Check both inboxes, confirm the change from the links we sent.",
      "You sign in with Google, so there&apos;s no password yet. Set one and you can sign in with either.",
      "Current password",
      "New password",
      "At least 8 characters",
      "Set password",
      "Change password",
      "Current password is incorrect.",
      "Password set. You can sign in with it as well as Google.",
      "Password updated.",
      "Your data",
      "Download your data",
      "Profile, posts, comments, follows and more, as JSON",
      "Couldn't export your data",
    ]) {
      expect(web, words).toContain(words);
      expect(phone, words).toContain(words);
    }
  });
});
