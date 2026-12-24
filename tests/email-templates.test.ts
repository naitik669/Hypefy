import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The emails pasted into Supabase. Quiet since 23 Dec 2026: "the template colors are so saturated". */

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("the emails", () => {
  const mail = (n: string) => read(`supabase/email-templates/${n}.html`).replace(/<!--[\s\S]*?-->/g, "");
  const NAMES = ["magic-link", "confirm-signup", "reset-password", "change-email"];

  it.each(NAMES)("%s: no lime but the dot in the name, and no dark text for dark mode to flip", (n) => {
    const html = mail(n);
    expect(html.match(/<span style="color:#a3e635;">\.<\/span>/g)!.length).toBeGreaterThan(0);
    const rest = html.replace(/<span style="color:#a3e635;">\.<\/span>/g, "");
    expect(rest).not.toMatch(/a3e635/i);
    const inks = [...rest.matchAll(/[";]color:#([0-9a-f]{6})/gi)].map((m) => parseInt(m[1].slice(0, 2), 16));
    expect(inks.length).toBeGreaterThan(3);
    expect(Math.min(...inks)).toBeGreaterThan(0x90);
  });

  it("each still carries what its flow needs", () => {
    for (const n of NAMES) expect(mail(n)).toContain('href="{{ .ConfirmationURL }}"');
    for (const n of ["magic-link", "confirm-signup"]) expect(mail(n)).toContain("{{ .Token }}");
    // A typed code can't reach the new-password screen.
    expect(mail("reset-password")).not.toContain(".Token");
    expect(mail("change-email")).toContain("{{ .Email }}");
    expect(mail("change-email")).toContain("{{ .NewEmail }}");
  });

  it("the code is one piece of text, so a press and hold copies all of it, with a button that copies it", () => {
    for (const n of ["magic-link", "confirm-signup"]) {
      expect(mail(n)).toMatch(/color:#ffffff;">\{\{ \.Token \}\}<\/span>/);
      expect(mail(n)).not.toContain("slice .Token");
      // After the #: a browser never sends that part to a server.
      expect(mail(n)).toContain('href="https://app.hypefy.chat/copy-code.html#{{ .Token }}"');
      // Digits together, for the phones that offer to fill a code in.
      expect(mail(n)).toMatch(/opacity:0;">\{\{ \.Token \}\} is your Hypefy code\./);
    }
  });
});
