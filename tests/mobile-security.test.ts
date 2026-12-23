import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import {
  FACTOR_NAME,
  codesLine,
  codesText,
  confirmEnrol,
  generateCodes,
  loadTwoFactor,
  recoveryReady,
  signOutOthers,
  startEnrol,
  turnOff,
  turnOffCodes,
  wrongCodeMessage,
  type SecurityAuth,
  type SecurityDb,
} from "@hypefy/core/two-factor";
import { SETTINGS_ROWS, NOT_YET } from "../apps/mobile/src/settings/rows";
import { isOpenPath } from "@/lib/invite-gate";
import { wordDifferences } from "./helpers/screen-words";

vi.mock("@sentry/nextjs", () => ({ captureException: () => {} }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
import { GET } from "@/app/api/mfa/recover/route";

/**
 * The phone's Settings → Security (18 Dec 2026), the web's
 * /settings/security. The module takes its clients as arguments, so it is
 * driven; only the screen's order of steps is read, with comments stripped.
 */

type Factor = { id: string; factor_type: string; status: string };

function fakes(opts: {
  factors?: Factor[];
  listError?: { message: string } | null;
  enrollError?: { message: string } | null;
  verifyError?: unknown;
  unenrollError?: unknown;
  signOutError?: unknown;
  rpc?: Record<string, { data: unknown; error: unknown }>;
}) {
  const log: string[] = [];
  const auth: SecurityAuth = {
    mfa: {
      listFactors: async () => {
        log.push("list");
        return { data: { all: opts.factors ?? [] }, error: opts.listError ?? null };
      },
      enroll: async (a) => {
        log.push(`enroll ${a.factorType} ${a.friendlyName} ${a.issuer}`);
        return opts.enrollError
          ? { data: null, error: opts.enrollError }
          : { data: { id: "new", totp: { qr_code: "<svg/>", secret: "SECRET" } }, error: null };
      },
      challengeAndVerify: async ({ factorId, code }) => {
        log.push(`verify ${factorId} ${code}`);
        return { error: opts.verifyError ?? null };
      },
      unenroll: async ({ factorId }) => {
        log.push(`unenroll ${factorId}`);
        return { error: opts.unenrollError ?? null };
      },
    },
    signOut: async ({ scope }) => {
      log.push(`signout ${scope}`);
      return { error: opts.signOutError ?? null };
    },
  };
  const db: SecurityDb = {
    rpc: async (fn, args) => {
      log.push(args ? `rpc ${fn} ${JSON.stringify(args)}` : `rpc ${fn}`);
      return opts.rpc?.[fn] ?? { data: null, error: null };
    },
  };
  return { auth, db, log };
}

describe("is recovery possible — asked of the site, fail closed", () => {
  it("only a clear configured:true opens enrolment", async () => {
    const answer = (ok: boolean, body: unknown) => async () => ({ ok, json: async () => body });
    expect(await recoveryReady(answer(true, { configured: true }), "https://s")).toBe(true);
    expect(await recoveryReady(answer(true, { configured: false }), "https://s")).toBe(false);
    expect(await recoveryReady(answer(true, { configured: "yes" }), "https://s")).toBe(false);
    expect(await recoveryReady(answer(false, { configured: true }), "https://s")).toBeNull();
    expect(
      await recoveryReady(async () => {
        throw new Error("offline");
      }, "https://s"),
    ).toBeNull();
  });

  it("asks the recover route on the given site", async () => {
    const seen: string[] = [];
    await recoveryReady(async (url) => {
      seen.push(url);
      return { ok: true, json: async () => ({}) };
    }, "https://app.hypefy.chat");
    expect(seen).toEqual(["https://app.hypefy.chat/api/mfa/recover"]);
  });

  describe("the route answers from the service-role key, and only that", () => {
    const before = process.env.SUPABASE_SERVICE_ROLE_KEY;
    afterEach(() => {
      if (before === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = before;
    });

    it("configured with the key, not without it, and never the key itself", async () => {
      process.env.SUPABASE_SERVICE_ROLE_KEY = "sk-very-secret";
      const on = await GET();
      const text = await on.text();
      expect(JSON.parse(text)).toEqual({ configured: true });
      expect(text).not.toContain("sk-very-secret");
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      expect(await (await GET()).json()).toEqual({ configured: false });
    });

    it("the phone can reach it past the invite wall", () => {
      expect(isOpenPath("/api/mfa/recover")).toBe(true);
    });
  });
});

describe("two-factor state", () => {
  it("on only with a VERIFIED totp factor, with the codes left", async () => {
    const on = fakes({
      factors: [{ id: "f1", factor_type: "totp", status: "verified" }],
      rpc: { mfa_recovery_codes_remaining: { data: 5, error: null } },
    });
    expect(await loadTwoFactor(on.auth, on.db)).toEqual({ stage: "on", factorId: "f1", remaining: 5 });

    const half = fakes({ factors: [{ id: "f1", factor_type: "totp", status: "unverified" }] });
    expect(await loadTwoFactor(half.auth, half.db)).toEqual({ stage: "off" });
    expect(half.log).not.toContain("rpc mfa_recovery_codes_remaining");
  });

  it("a list or a count that could not be read is neither off nor none", async () => {
    const refused = fakes({ listError: { message: "x" } });
    expect(await loadTwoFactor(refused.auth, refused.db)).toEqual({ stage: "failed" });
    const factors = [{ id: "f1", factor_type: "totp", status: "verified" }];
    for (const answer of [{ data: null, error: { message: "x" } }, { data: null, error: null }]) {
      const f = fakes({ factors, rpc: { mfa_recovery_codes_remaining: answer } });
      expect(await loadTwoFactor(f.auth, f.db)).toEqual({ stage: "failed" });
    }
  });
});

describe("turning it on", () => {
  it("clears abandoned unverified factors first, then enrols under the fixed name", async () => {
    const f = fakes({
      factors: [
        { id: "old", factor_type: "totp", status: "unverified" },
        { id: "keep", factor_type: "totp", status: "verified" },
        { id: "phone", factor_type: "phone", status: "unverified" },
      ],
    });
    expect(await startEnrol(f.auth)).toEqual({ ok: true, factorId: "new", qr: "<svg/>", secret: "SECRET" });
    expect(f.log).toEqual(["list", "unenroll old", `enroll totp ${FACTOR_NAME} Hypefy`]);
    expect(FACTOR_NAME).toBe("Authenticator");
  });

  it("a refused enrolment is GoTrue's message, or the web's fallback", async () => {
    const f = fakes({ enrollError: { message: "Too many factors" } });
    expect(await startEnrol(f.auth)).toEqual({ ok: false, error: "Too many factors" });
    const g = fakes({ enrollError: {} as { message: string } });
    expect(await startEnrol(g.auth)).toEqual({ ok: false, error: "Couldn't start setup. Try again." });
  });

  it("a right code turns it on and only then writes the alert", async () => {
    const f = fakes({});
    expect(await confirmEnrol(f.auth, f.db, "new", "12 34 56", 0)).toBeNull();
    expect(f.log).toEqual([
      "verify new 123456",
      'rpc log_security_alert {"p_body":"Two-factor authentication was turned on"}',
    ]);
  });

  it("a wrong code writes no alert; the third miss blames the clock", async () => {
    const f = fakes({ verifyError: new Error("bad") });
    expect(await confirmEnrol(f.auth, f.db, "new", "000000", 0)).toBe(wrongCodeMessage(0));
    expect(await confirmEnrol(f.auth, f.db, "new", "000000", 2)).toBe(wrongCodeMessage(2));
    expect(wrongCodeMessage(1)).toMatch(/30 seconds/);
    expect(wrongCodeMessage(2)).toMatch(/clock/);
    expect(f.log.some((l) => l.includes("log_security_alert"))).toBe(false);
  });

  it("fewer than six digits never reaches GoTrue", async () => {
    const f = fakes({});
    expect(await confirmEnrol(f.auth, f.db, "new", "12a45", 0)).toMatch(/6-digit/);
    expect(f.log).toEqual([]);
  });
});

describe("turning it off", () => {
  it("removes the factor, clears the codes, writes the alert — in that order", async () => {
    const f = fakes({});
    expect(await turnOff(f.auth, f.db, "f1")).toBe(true);
    expect(f.log).toEqual([
      "unenroll f1",
      "rpc clear_mfa_recovery_codes",
      'rpc log_security_alert {"p_body":"Two-factor authentication was turned off"}',
    ]);
  });

  it("a refused removal clears nothing and logs nothing", async () => {
    const f = fakes({ unenrollError: new Error("aal2 required") });
    expect(await turnOff(f.auth, f.db, "f1")).toBe(false);
    expect(f.log).toEqual(["unenroll f1"]);
  });

  it("the phone's screen confirms who is asking before anything that weakens the account", () => {
    const src = readFileSync("apps/mobile/app/settings/security.tsx", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1");
    const body = (name: string) => {
      const start = src.indexOf(`const ${name} = async`);
      expect(start, name).toBeGreaterThan(-1);
      return src.slice(start, src.indexOf("\n  };", start));
    };
    expect(body("disable")).toMatch(/if \(!on \|\| !\(await confirmed\("authenticator"\)\)\) return;[\s\S]*turnOff\(auth/);
    expect(body("disableCodes")).toMatch(/if \(!on \|\| !\(await confirmed\("codes"\)\)\) return;[\s\S]*turnOffCodes\(db/);
    expect(body("askForCodes")).toMatch(/if \(await confirmed\("codes"\)\) await makeCodes\(/);
    expect(body("confirmed")).toMatch(/const ok = await ask\(\);[\s\S]*return ok;/);
    // Each has the one way in, and a set is shown unasked only straight after setup.
    expect(src.match(/turnOff\(auth/g)).toHaveLength(1);
    expect(src.match(/turnOffCodes\(db/g)).toHaveLength(1);
    expect(src.match(/makeCodes\(/g)).toHaveLength(2);
    expect(body("finish")).toMatch(/await makeCodes\(setup\.factorId\)/);
  });
});

describe("backup codes", () => {
  it("a new set is the strings the RPC returned; a refusal or an empty set is null", async () => {
    const f = fakes({ rpc: { generate_mfa_recovery_codes: { data: ["a1", "b2", 3], error: null } } });
    expect(await generateCodes(f.db)).toEqual(["a1", "b2"]);
    for (const answer of [{ data: null, error: { message: "x" } }, { data: [], error: null }]) {
      expect(await generateCodes(fakes({ rpc: { generate_mfa_recovery_codes: answer } }).db)).toBeNull();
    }
  });

  it("turning them off clears them, then writes the alert; a refusal writes none", async () => {
    const f = fakes({});
    expect(await turnOffCodes(f.db)).toBe(true);
    expect(f.log).toEqual([
      "rpc clear_mfa_recovery_codes",
      'rpc log_security_alert {"p_body":"Backup codes were turned off"}',
    ]);
    const g = fakes({ rpc: { clear_mfa_recovery_codes: { data: null, error: { message: "x" } } } });
    expect(await turnOffCodes(g.db)).toBe(false);
    expect(g.log).toEqual(["rpc clear_mfa_recovery_codes"]);
  });

  it("the line under the switch", () => {
    expect(codesLine(null)).toBe("Turn on the authenticator app first");
    expect(codesLine(0)).toMatch(/^None saved/);
    expect(codesLine(1)).toBe("1 code left");
    expect(codesLine(8)).toBe("8 codes left");
  });

  it("the saved text", () => {
    expect(codesText(["aaaa-bbbb", "cccc-dddd"])).toBe(
      "Hypefy backup codes\nEach code works once. Keep them somewhere you can reach without your phone.\n\naaaa-bbbb\ncccc-dddd\n",
    );
  });
});

describe("sign out everywhere else", () => {
  it("scope others, then the alert", async () => {
    const f = fakes({});
    expect(await signOutOthers(f.auth, f.db)).toBe(true);
    expect(f.log).toEqual(["signout others", 'rpc log_security_alert {"p_body":"Signed out of all other devices"}']);
  });

  it("a refused sign-out writes no alert", async () => {
    const f = fakes({ signOutError: new Error("x") });
    expect(await signOutOthers(f.auth, f.db)).toBe(false);
    expect(f.log).toEqual(["signout others"]);
  });
});

describe("the Settings row", () => {
  it("Security sits after Account, as on the web, and is no longer 'not yet'", () => {
    const labels = SETTINGS_ROWS.map((r) => r.label);
    expect(labels.indexOf("Security")).toBe(labels.indexOf("Account") + 1);
    expect(SETTINGS_ROWS.find((r) => r.label === "Security")?.path).toBe("/settings/security");
    expect(NOT_YET as readonly string[]).not.toContain("Security");
  });
});

describe("the two Security screens", () => {
  it("say the same things, but for what the platform forces", () => {
    const off = wordDifferences(
      ["src/components/settings/TwoStepSwitches.tsx", "src/components/settings/SessionsCard.tsx", "src/app/(app)/settings/security/page.tsx"],
      ["apps/mobile/app/settings/security.tsx"],
    );
    expect(off.phone).toEqual([
      // The web's second sentence is about its account switcher, which the phone has none of.
      "Every other device will need to sign in again.",
      "Menlo", // a font
    ]);
    expect(off.web).toEqual([
      "Enter", // a key
      "Every other device will need to sign in again. Your saved accounts on this device are cleared too, since their sessions end as well.",
      "Signed out of all other devices", // the alert, which the phone writes from core
    ]);
    expect(off.shared).toBeGreaterThan(40);
  });
});
