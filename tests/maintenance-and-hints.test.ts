import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { maintenanceAnswer, maintenanceOn } from "@/lib/maintenance";

/**
 * "Back soon" when Hypefy is down on purpose. (The first-run tips this file
 * also covered were removed on 1 Dec 2026: see tests/no-coach-marks.test.ts.)
 */

describe("maintenance mode", () => {
  it("is off unless it is switched on, exactly", () => {
    expect(maintenanceOn({})).toBe(false);
    expect(maintenanceOn({ MAINTENANCE_MODE: "off" })).toBe(false);
    expect(maintenanceOn({ MAINTENANCE_MODE: "1" })).toBe(false);
    expect(maintenanceOn({ MAINTENANCE_MODE: "on" })).toBe(true);
  });

  it("shows the screen for pages and answers 503-style for the API", () => {
    for (const p of ["/", "/home", "/shots", "/messages/abc", "/u/maya", "/settings/account"]) {
      expect(maintenanceAnswer(p)).toBe("page");
    }
    for (const p of ["/api/push", "/api/music", "/api/account/delete"]) {
      expect(maintenanceAnswer(p)).toBe("api");
    }
  });

  it("keeps up what people are owed regardless", () => {
    for (const p of ["/privacy", "/terms", "/guidelines", "/cookies", "/delete-account", "/child-safety", "/maintenance"]) {
      expect(maintenanceAnswer(p)).toBe("pass");
    }
  });

  it("keeps up the files the screen itself needs, and the app's version check", () => {
    for (const p of ["/_next/static/chunks/x.js", "/icons/icon-192.png", "/favicon.ico", "/offline.html", "/api/version"]) {
      expect(maintenanceAnswer(p)).toBe("pass");
    }
  });

  it("is decided before anything reaches the database", () => {
    const proxy = readFileSync("src/proxy.ts", "utf8");
    expect(proxy.indexOf("if (maintenanceOn())")).toBeGreaterThan(0);
    expect(proxy.indexOf("if (maintenanceOn())")).toBeLessThan(proxy.indexOf("isGateDisabled()"));
    expect(proxy.indexOf("if (maintenanceOn())")).toBeLessThan(proxy.indexOf("await updateSession(request)"));
    expect(proxy).toContain('NextResponse.rewrite(new URL("/maintenance", request.url)');
    expect(proxy).toContain("status: 503");
  });

  it("the screen needs no session and no database", () => {
    const page = readFileSync("src/app/maintenance/page.tsx", "utf8");
    expect(page).not.toMatch(/supabase|createClient|cookies\(\)/);
    expect(page).toContain("Back soon");
  });
});
