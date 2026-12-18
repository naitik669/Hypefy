import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import {
  FACTOR_NAME,
  codesButton,
  codesLine,
  codesText,
  confirmEnrol,
  generateCodes,
  loadTwoFactor,
  qrXml,
  recoveryReady,
  signOutOthers,
  startEnrol,
  turnOff,
  wrongCodeMessage,
  type SecurityAuth,
  type SecurityDb,
} from "../apps/mobile/src/settings/security";
import { SETTINGS_ROWS, NOT_YET } from "../apps/mobile/src/settings/rows";
import { isOpenPath } from "@/lib/invite-gate";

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

  it("a refused list reads as off, as on the web", async () => {
    const f = fakes({ factors: [{ id: "f1", factor_type: "totp", status: "verified" }], listError: { message: "x" } });
    expect(await loadTwoFactor(f.auth, f.db)).toEqual({ stage: "off" });
  });

  it("an unreadable count reads as none left", async () => {
    const f = fakes({
      factors: [{ id: "f1", factor_type: "totp", status: "verified" }],
      rpc: { mfa_recovery_codes_remaining: { data: null, error: { message: "x" } } },
    });
    expect(await loadTwoFactor(f.auth, f.db)).toEqual({ stage: "on", factorId: "f1", remaining: 0 });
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

  it("the screen asks 'Confirm it's you' fresh, and turns off only after it passes", () => {
    const src = readFileSync("apps/mobile/app/settings/security.tsx", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1");
    const start = src.indexOf("const finishOff = async");
    const body = src.slice(start, src.indexOf("};", start));
    const check = body.indexOf("confirmIdentity(");
    const bail = body.indexOf("if (problem)");
    const off = body.indexOf("turnOff(");
    expect(check).toBeGreaterThan(-1);
    expect(bail).toBeGreaterThan(check);
    expect(off).toBeGreaterThan(bail);
    // The confirm dialog opens the step-up; nothing else calls turnOff.
    expect(src.match(/turnOff\(/g)).toHaveLength(1);
    expect(src).toMatch(/onPress: \(\) => void openStepUp\(\)/);
  });
});

describe("recovery codes", () => {
  it("a new set is the strings the RPC returned; a refusal is null", async () => {
    const f = fakes({ rpc: { generate_mfa_recovery_codes: { data: ["a1", "b2", 3], error: null } } });
    expect(await generateCodes(f.db)).toEqual(["a1", "b2"]);
    const g = fakes({ rpc: { generate_mfa_recovery_codes: { data: null, error: { message: "x" } } } });
    expect(await generateCodes(g.db)).toBeNull();
  });

  it("the web's words for the count and the button", () => {
    expect(codesLine(null)).toBe("Checking…");
    expect(codesLine(0)).toMatch(/None left/);
    expect(codesLine(1)).toBe("1 unused code left.");
    expect(codesLine(8)).toBe("8 unused codes left.");
    expect(codesButton(0, false)).toBe("Generate codes");
    expect(codesButton(3, false)).toBe("Generate new codes");
    expect(codesButton(3, true)).toBe("Generating…");
  });

  it("the saved text is the web's download, word for word", () => {
    expect(codesText(["aaaa-bbbb", "cccc-dddd"])).toBe(
      "Hypefy recovery codes\nEach code works once. Keep them somewhere you can reach without your phone.\n\naaaa-bbbb\ncccc-dddd\n",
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

describe("the QR", () => {
  it("raw SVG passes through; a data: URL is unwrapped", () => {
    expect(qrXml("<svg a='1'/>")).toBe("<svg a='1'/>");
    expect(qrXml("data:image/svg+xml;utf-8,<svg/>")).toBe("<svg/>");
    expect(qrXml("data:image/svg+xml;utf8,%3Csvg%2F%3E")).toBe("<svg/>");
    expect(qrXml(`data:image/svg+xml;base64,${btoa("<svg/>")}`)).toBe("<svg/>");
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
